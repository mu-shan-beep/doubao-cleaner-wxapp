const cloud = require('wx-server-sdk');
const fs = require('fs');
const { exec } = require('child_process');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event, context) => {
  const { videoFileID } = event;

  try {
    const downloadResult = await cloud.downloadFile({ fileID: videoFileID });
    const videoPath = downloadResult.tempFilePath;

    const audioPath = await extractAudio(videoPath);
    const videoDuration = await getVideoDuration(videoPath);
    const asrResult = await performASR(audioPath, videoDuration);

    cleanupFile(audioPath);

    return {
      success: true,
      text: asrResult.text,
      timestamps: asrResult.timestamps,
      segments: asrResult.segments
    };

  } catch (error) {
    console.error('ASR Error:', error);
    return { success: false, error: error.message };
  }
};

function extractAudio(videoPath) {
  const audioPath = `/tmp/audio_${Date.now()}.wav`;
  const safePath = sanitizePath(videoPath);
  const cmd = `ffmpeg -i "${safePath}" -vn -acodec pcm_s16le -ar 16000 -ac 1 -y "${audioPath}"`;

  return new Promise((resolve, reject) => {
    exec(cmd, { timeout: 120000 }, (err) => {
      if (err) {
        reject(new Error('音频提取失败: ' + err.message));
      } else {
        resolve(audioPath);
      }
    });
  });
}

function getVideoDuration(videoPath) {
  const safePath = sanitizePath(videoPath);
  return new Promise((resolve) => {
    const cmd = `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${safePath}"`;
    exec(cmd, (err, stdout) => {
      if (err || !stdout.trim()) {
        resolve(10);
      } else {
        resolve(parseFloat(stdout.trim()) || 10);
      }
    });
  });
}

async function performASR(audioPath, videoDuration) {
  try {
    const result = await callFunASR(audioPath);
    const timestamps = generateTimestamps(result.text, videoDuration * 1000);
    return {
      text: result.text,
      timestamps: timestamps,
      segments: splitIntoSegments(result.text, timestamps)
    };
  } catch (error) {
    console.error('FunASR Error:', error);
    return generateFallbackResult(videoDuration * 1000);
  }
}

function callFunASR(audioPath) {
  const safePath = sanitizePath(audioPath);
  return new Promise((resolve, reject) => {
    const script = `
from funasr import AutoModel
import json
model = AutoModel(model='paraformer-zh', vad_model='fsmn-vad', punc_model='ct-punc', disable_update=True)
result = model.generate(input=['${safePath}'], batch_size_s=300, merge_vad=True)
text = result[0]['text'] if result else ''
print(json.dumps({'text': text}))
`.trim();

    const tmpScript = `/tmp/asr_${Date.now()}.py`;
    fs.writeFileSync(tmpScript, script, 'utf-8');

    exec(`python3 "${tmpScript}"`, { timeout: 300000 }, (err, stdout) => {
      try { fs.unlinkSync(tmpScript); } catch (e) {}
      if (err) {
        reject(err);
      } else {
        try {
          const parsed = JSON.parse(stdout.trim());
          resolve({ text: parsed.text || '' });
        } catch (e) {
          resolve({ text: stdout.trim() });
        }
      }
    });
  });
}

function sanitizePath(filePath) {
  return filePath.replace(/[;"'`$|&<>]/g, '');
}

function generateTimestamps(text, durationMs) {
  if (!text || text.length === 0) return [];

  const timestamps = [];
  const chars = text.split('');
  const avgTime = durationMs / chars.length;

  let currentTime = 0;
  for (const char of chars) {
    timestamps.push([Math.round(currentTime), Math.round(currentTime + avgTime)]);
    currentTime += avgTime;
  }

  return timestamps;
}

function splitIntoSegments(text, timestamps) {
  if (!text || !timestamps || timestamps.length === 0) return [];

  const sentences = text.split(/[，。！？；：]/).filter(s => s.trim().length > 0);
  const segments = [];
  const tsPerSent = Math.floor(timestamps.length / Math.max(sentences.length, 1));

  let startIdx = 0;
  for (const sent of sentences) {
    if (sent.trim() && startIdx < timestamps.length) {
      const endIdx = Math.min(startIdx + tsPerSent, timestamps.length);
      segments.push({
        start: timestamps[startIdx][0],
        end: timestamps[endIdx - 1][1],
        text: sent.trim()
      });
      startIdx = endIdx;
    }
  }

  return segments;
}

function generateFallbackResult(durationMs) {
  return {
    text: '',
    timestamps: [],
    segments: []
  };
}

function cleanupFile(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (e) {
    console.error(`Failed to cleanup ${filePath}:`, e);
  }
}
