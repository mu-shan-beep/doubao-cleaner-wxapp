const cloud = require('wx-server-sdk');
const fs = require('fs');
const { exec } = require('child_process');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event, context) => {
  const { videoFileID, watermarkRegions } = event;

  let videoPath = '';
  let outputPath = '';

  try {
    videoPath = await downloadVideo(videoFileID);
    const videoDuration = await getVideoDuration(videoPath);
    outputPath = await processVideo(videoPath, videoDuration, watermarkRegions);
    const resultFileID = await uploadToCloud(outputPath);

    return {
      success: true,
      fileID: resultFileID
    };

  } catch (error) {
    console.error('Watermark Removal Error:', error);
    return { success: false, error: error.message };
  } finally {
    cleanup([videoPath, outputPath]);
  }
};

const DEFAULT_WATERMARK_REGIONS = [
  { startSec: 0, endSec: 4, x: 510, y: 1170, w: 180, h: 70, name: '右下' },
  { startSec: 3, endSec: 7, x: 20, y: 600, w: 170, h: 60, name: '左中' },
  { startSec: 6, endSec: 10, x: 510, y: 20, w: 180, h: 70, name: '右上' }
];

async function downloadVideo(fileID) {
  const tempFile = await cloud.downloadFile({ fileID });
  const tempPath = `/tmp/video_${Date.now()}.mp4`;
  fs.copyFileSync(tempFile.tempFilePath, tempPath);
  return tempPath;
}

function getVideoDuration(videoPath) {
  return new Promise((resolve, reject) => {
    const cmd = `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${videoPath}"`;
    exec(cmd, (err, stdout, stderr) => {
      if (err) {
        reject(new Error('Failed to get video duration'));
      } else {
        resolve(parseFloat(stdout.trim()) || 10);
      }
    });
  });
}

function processVideo(videoPath, videoDuration, watermarkRegions) {
  const regions = watermarkRegions || DEFAULT_WATERMARK_REGIONS;
  const outputPath = `/tmp/clean_${Date.now()}.mp4`;

  const filterComplex = buildTimeAwareFilterComplex(regions, videoDuration);

  const cmd = `ffmpeg -i "${videoPath}" -vf "${filterComplex}" -c:a copy -y "${outputPath}"`;

  return new Promise((resolve, reject) => {
    exec(cmd, { timeout: 300000 }, (err, stdout, stderr) => {
      if (err) {
        console.error('FFmpeg error:', stderr);
        reject(new Error(`FFmpeg failed: ${stderr}`));
      } else {
        resolve(outputPath);
      }
    });
  });
}

function buildTimeAwareFilterComplex(regions, videoDuration) {
  const filters = [];

  for (let i = 0; i < regions.length; i++) {
    const region = regions[i];
    const delogoFilter = `delogo=x=${region.x}:y=${region.y}:w=${region.w}:h=${region.h}`;

    if (region.startSec > 0 || region.endSec < videoDuration) {
      const enableExpr = `between(t\\,${region.startSec}\\,${region.endSec})`;
      filters.push(`${delogoFilter}:enable='${enableExpr}'`);
    } else {
      filters.push(delogoFilter);
    }
  }

  return filters.join(',');
}

async function uploadToCloud(filePath) {
  const cloudPath = `processed/${Date.now()}_clean.mp4`;
  const uploadResult = await cloud.uploadFile({
    tempFilePath: filePath,
    cloudPath: cloudPath
  });
  return uploadResult.fileID;
}

function cleanup(files) {
  for (const file of files) {
    if (!file) continue;
    try {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
      }
    } catch (e) {
      console.error(`Failed to cleanup ${file}:`, e);
    }
  }
}
