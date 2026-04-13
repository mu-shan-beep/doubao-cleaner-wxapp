Page({
  data: {
    videoUrl: '',
    videoFileID: '',
    hasSubtitle: false,
    removeWatermark: false,
    subtitles: [],
    localVideoPath: '',
    saving: false
  },

  onLoad(options) {
    if (options.videoUrl) {
      this.setData({ videoUrl: decodeURIComponent(options.videoUrl) });
    }
    if (options.hasSubtitle === 'true') {
      this.setData({ hasSubtitle: true });
    }
    if (options.removeWatermark === 'true') {
      this.setData({ removeWatermark: true });
    }
    if (options.videoFileID) {
      this.setData({ videoFileID: decodeURIComponent(options.videoFileID) });
    }
    if (options.subtitleFileID) {
      this.loadSubtitles(decodeURIComponent(options.subtitleFileID));
    }
  },

  async loadSubtitles(subtitleFileID) {
    if (!subtitleFileID) return;

    try {
      const result = await wx.cloud.getTempFileURL({
        fileList: [subtitleFileID]
      });

      if (result.fileList && result.fileList.length > 0) {
        const url = result.fileList[0].tempFileURL;
        const res = await new Promise((resolve, reject) => {
          wx.request({
            url: url,
            success: resolve,
            fail: reject
          });
        });

        if (res.statusCode === 200 && res.data) {
          const data = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
          if (data.segments && data.segments.length > 0) {
            const subtitles = data.segments.map(seg => ({
              time: this.formatMs(seg.start) + ' - ' + this.formatMs(seg.end),
              text: seg.text || ''
            }));
            this.setData({ subtitles });
          }
        }
      }
    } catch (e) {
      console.error('Failed to load subtitles:', e);
    }
  },

  formatMs(ms) {
    const s = ms / 1000;
    const minutes = Math.floor(s / 60);
    const seconds = Math.floor(s % 60);
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  },

  async saveToAlbum() {
    if (this.data.saving) return;
    this.setData({ saving: true });

    try {
      let localPath = this.data.localVideoPath;

      if (!localPath) {
        wx.showLoading({ title: '下载视频中...' });

        const downloadResult = await new Promise((resolve, reject) => {
          wx.downloadFile({
            url: this.data.videoUrl,
            success: resolve,
            fail: reject
          });
        });

        if (downloadResult.statusCode !== 200) {
          throw new Error('下载视频失败');
        }

        localPath = downloadResult.tempFilePath;
        this.setData({ localVideoPath: localPath });
        wx.hideLoading();
      }

      await wx.saveVideoToPhotosAlbum({
        filePath: localPath
      });

      wx.showToast({ title: '保存成功', icon: 'success' });

    } catch (err) {
      wx.hideLoading();

      if (err.errMsg && err.errMsg.includes('auth deny')) {
        wx.showModal({
          title: '提示',
          content: '需要授权保存到相册的权限，是否前往设置？',
          confirmText: '去设置',
          success: (res) => {
            if (res.confirm) {
              wx.openSetting();
            }
          }
        });
      } else {
        wx.showToast({ title: '保存失败: ' + (err.errMsg || err.message || ''), icon: 'none' });
      }
    } finally {
      this.setData({ saving: false });
    }
  },

  onShareAppMessage() {
    return {
      title: '豆包去水印 - 智能去除视频水印',
      path: '/pages/index/index'
    };
  }
});
