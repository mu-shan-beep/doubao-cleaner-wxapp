const cloud = require('wx-server-sdk');
const fs = require('fs');
const { exec } = require('child_process');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event, context) => {
  const { videoFileID, subtitleContent } = event;

  let videoPath = '';
  let subtitlePath = '';
  let outputPath = '';

  try {
    videoPath = await downloadVideo(videoFileID);
    subtitlePath = await createASSFile(subtitleContent);
    outputPath = await burnSubtitle(videoPath, subtitlePath);
    const resultFileID = await uploadToCloud(outputPath);

    return {
      success: true,
      fileID: resultFileID
    };

  } catch (error) {
    console.error('Subtitle Burn Error:', error);
    return { success: false, error: error.message };
  } finally {
    cleanup([videoPath, subtitlePath, outputPath]);
  }
};

async function downloadVideo(fileID) {
  const tempFile = await cloud.downloadFile({ fileID });
  const tempPath = `/tmp/video_${Date.now()}.mp4`;
  fs.copyFileSync(tempFile.tempFilePath, tempPath);
  return tempPath;
}

async function createASSFile(subtitleContent) {
  const assPath = `/tmp/subtitle_${Date.now()}.ass`;

  const assHeader = `[Script Info]
Title: 豆包去水印 - 网红字幕
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,SourceHanSansCN Bold,52,&H00FFD700,&H00FFA500,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,5,4,2,20,20,85,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  let dialogueLines = '';

  for (const seg of subtitleContent.segments || []) {
    const startTime = formatTime(seg.start);
    const endTime = formatTime(seg.end);
    const text = escapeASSText(seg.text);
    dialogueLines += `Dialogue: 0,${startTime},${endTime},Default,,0,0,0,\\fad(400,400){\\fscx100\\fscy100}${text}\n`;
  }

  const assContent = assHeader + dialogueLines;
  fs.writeFileSync(assPath, assContent, 'utf-8');

  return assPath;
}

function escapeASSText(text) {
  if (!text) return '';
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\n/g, '\\N');
}

function formatTime(ms) {
  const s = ms / 1000;
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = Math.floor(s % 60);
  const centiseconds = Math.floor((s % 1) * 100);

  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`;
}

function burnSubtitle(videoPath, subtitlePath) {
  const outputPath = `/tmp/output_${Date.now()}.mp4`;
  const cmd = `ffmpeg -i "${videoPath}" -vf "ass=${subtitlePath}" -c:a copy -y "${outputPath}"`;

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

async function uploadToCloud(filePath) {
  const cloudPath = `processed/${Date.now()}_output.mp4`;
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
