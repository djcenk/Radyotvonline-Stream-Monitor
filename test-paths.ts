import ffmpegPath from 'ffmpeg-static';
import ffprobePath from 'ffprobe-static';
import fs from 'fs';

const ffPath = (ffprobePath as any).path || ffprobePath;

console.log('FFMPEG_PATH_IN_MODULE:', ffmpegPath);
console.log('FFPROBE_PATH_IN_MODULE:', ffPath);

if (ffmpegPath) {
  console.log('FFMPEG EXISTS:', fs.existsSync(ffmpegPath));
}
if (ffPath) {
  console.log('FFPROBE EXISTS:', fs.existsSync(ffPath));
}
