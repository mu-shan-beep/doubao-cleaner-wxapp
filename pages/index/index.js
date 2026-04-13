const MAX_VIDEO_SIZE = 100 * 1024 * 1024;
const MAX_VIDEO_DURATION = 120;

Page({
  data: {
    videoSrc: '',
    videoInfo: null,
    removeWatermark: true,
    addSubtitle: true,
    processing: false,
    processStep: '',
    progress: 0
  },

  _lastProgressUpdate: 0,

  onPreviewTap() {
    if (!this.data.videoSrc) {
      this.selectVideo();
    }
  },

  onVideoTap() {
  },

  selectVideo() {
    if (this.data.processing) return;

    wx.chooseMedia({
      count: 1,
      mediaType: ['video'],
      sourceType: ['album', 'camera'],
      maxDuration: MAX_VIDEO_DURATION,
      camera: 'back',
      success: (res) => {
        const tempFile = res.tempFiles[0];
        const tempFilePath = tempFile.tempFilePath;
        const fileSize = tempFile.size;
        const duration = tempFile.duration;

        if (fileSize > MAX_VIDEO_SIZE) {
          wx.showModal({
            title: '文件过大',
            content: `视频大小 ${(fileSize / 1024 / 1024).toFixed(1)}MB 超过限制 100MB，请选择更小的视频`,
            showCancel: false
          });
          return;
        }

        if (duration > MAX_VIDEO_DURATION) {
          wx.showModal({
            title: '时长超限',
            content: `视频时长 ${Math.round(duration)}秒 超过限制 ${MAX_VIDEO_DURATION}秒`,
            showCancel: false
          });
          return;
        }

        this.setData({
          videoSrc: tempFilePath,
          videoInfo: {
            size: (fileSize / 1024 / 1024).toFixed(2) + ' MB',
            duration: Math.round(duration) + ' 秒'
          }
        });
      },
      fail: () => {
        wx.showToast({ title: '选择视频失败', icon: 'none' });
      }
    });
  },

  onWatermarkChange(e) {
    this.setData({ removeWatermark: e.detail.value });
  },

  onSubtitleChange(e) {
    this.setData({ addSubtitle: e.detail.value });
  },

  async startProcess() {
    if (!this.data.videoSrc) {
      wx.showToast({ title: '请先选择视频', icon: 'none' });
      return;
    }

    if (!this.data.removeWatermark && !this.data.addSubtitle) {
      wx.showToast({ title: '请至少选择一项功能', icon: 'none' });
      return;
    }

    this.setData({ processing: true, progress: 0, processStep: '' });

    try {
      this.setData({ processStep: '上传视频到云端...', progress: 5 });
      const videoFileID = await this.uploadVideo();
      let currentFileID = videoFileID;

      if (this.data.removeWatermark) {
        this.setData({ processStep: '去除水印...', progress: 20 });
        const cleanFileID = await this.callWatermarkRemoval(currentFileID);
        currentFileID = cleanFileID;
      }

      let subtitleFileID = '';
      if (this.data.addSubtitle) {
        this.setData({ processStep: '语音识别...', progress: 45 });
        const asrResult = await this.callASR(currentFileID);

        this.setData({ processStep: '生成字幕...', progress: 65 });
        const subtitleContent = this.generateSubtitle(asrResult);

        if (subtitleContent.segments && subtitleContent.segments.length > 0) {
          subtitleFileID = await this.uploadSubtitleData(subtitleContent);
        }

        this.setData({ processStep: '烧录字幕...', progress: 80 });
        const finalFileID = await this.callSubtitleBurn(currentFileID, subtitleContent);
        currentFileID = finalFileID;
      }

      this.setData({ processStep: '获取结果...', progress: 95 });
      await this.goToResult(currentFileID, subtitleFileID);

    } catch (error) {
      console.error('Process error:', error);
      wx.showModal({
        title: '处理失败',
        content: error.message || '未知错误，请重试',
        showCancel: false
      });
    } finally {
      this.setData({ processing: false, processStep: '', progress: 0 });
    }
  },

  uploadVideo() {
    return new Promise((resolve, reject) => {
      const uploadTask = wx.cloud.uploadFile({
        cloudPath: `original/${Date.now()}_${Math.random().toString(36).substring(2, 10)}.mp4`,
        filePath: this.data.videoSrc,
        success: (res) => {
          resolve(res.fileID);
        },
        fail: (err) => {
          reject(new Error('上传视频失败: ' + (err.errMsg || '')));
        }
      });

      uploadTask.onProgressUpdate((res) => {
        const now = Date.now();
        if (now - this._lastProgressUpdate > 300) {
          this._lastProgressUpdate = now;
          this.setData({ progress: Math.min(Math.round(res.progress * 0.2), 19) });
        }
      });
    });
  },

  uploadSubtitleData(subtitleContent) {
    return new Promise((resolve, reject) => {
      const fs = wx.getFileSystemManager();
      const tempPath = `${wx.env.USER_DATA_PATH}/subtitle_${Date.now()}.json`;
      fs.writeFileSync(tempPath, JSON.stringify(subtitleContent), 'utf-8');

      wx.cloud.uploadFile({
        cloudPath: `subtitle/${Date.now()}.json`,
        filePath: tempPath,
        success: (res) => {
          fs.unlinkSync(tempPath);
          resolve(res.fileID);
        },
        fail: (err) => {
          try { fs.unlinkSync(tempPath); } catch (e) {}
          reject(new Error('上传字幕数据失败'));
        }
      });
    });
  },

  callWatermarkRemoval(videoFileID) {
    return new Promise((resolve, reject) => {
      wx.cloud.callFunction({
        name: 'watermarkRemoval',
        data: { videoFileID },
        success: (res) => {
          if (res.result && res.result.success) {
            resolve(res.result.fileID);
          } else {
            reject(new Error(res.result ? res.result.error : '水印去除失败'));
          }
        },
        fail: () => {
          reject(new Error('水印去除云函数调用失败'));
        }
      });
    });
  },

  callASR(videoFileID) {
    return new Promise((resolve, reject) => {
      wx.cloud.callFunction({
        name: 'asr',
        data: { videoFileID },
        success: (res) => {
          if (res.result && res.result.success) {
            resolve(res.result);
          } else {
            reject(new Error(res.result ? res.result.error : '语音识别失败'));
          }
        },
        fail: () => {
          reject(new Error('语音识别云函数调用失败'));
        }
      });
    });
  },

  generateSubtitle(asrResult) {
    return {
      segments: asrResult.segments || []
    };
  },

  callSubtitleBurn(videoFileID, subtitleContent) {
    return new Promise((resolve, reject) => {
      wx.cloud.callFunction({
        name: 'subtitleBurn',
        data: { videoFileID, subtitleContent },
        success: (res) => {
          if (res.result && res.result.success) {
            resolve(res.result.fileID);
          } else {
            reject(new Error(res.result ? res.result.error : '字幕烧录失败'));
          }
        },
        fail: () => {
          reject(new Error('字幕烧录云函数调用失败'));
        }
      });
    });
  },

  async goToResult(finalVideoID, subtitleFileID) {
    try {
      const downloadResult = await wx.cloud.getTempFileURL({
        fileList: [finalVideoID]
      });

      const videoUrl = downloadResult.fileList[0].tempFileURL;
      const hasSubtitle = this.data.addSubtitle;
      const removeWatermark = this.data.removeWatermark;

      wx.redirectTo({
        url: `/pages/result/result?videoUrl=${encodeURIComponent(videoUrl)}&hasSubtitle=${hasSubtitle}&removeWatermark=${removeWatermark}&videoFileID=${encodeURIComponent(finalVideoID)}&subtitleFileID=${encodeURIComponent(subtitleFileID)}`
      });
    } catch (err) {
      throw new Error('获取结果链接失败');
    }
  },

  reset() {
    this.setData({
      videoSrc: '',
      videoInfo: null,
      progress: 0,
      processStep: ''
    });
  }
});
