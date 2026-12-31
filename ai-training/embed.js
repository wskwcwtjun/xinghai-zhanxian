'use strict';
const fs = require('fs'); const path = require('path');
const ckFile = process.argv[2] || path.join(__dirname, 'checkpoint2.json');
const ck = JSON.parse(fs.readFileSync(ckFile, 'utf8'));
const rounded = ck.weights.map(x => Math.round(x * 10000) / 10000);
const indexPath = process.env.GAME_HTML ||
  [path.join(__dirname, '..', 'index.html'),
   path.join(process.env.HOME || '', 'workspace/ts-spaces/sha-luo-man-she-shi-zhan-ji-you-xi/index.html')]
    .find(p => fs.existsSync(p));
let s = fs.readFileSync(indexPath, 'utf8');
const stats = process.argv[3] || '';
const block = `/* trained weights: ${stats} */\nAI_WEIGHTS=[${rounded.join(',')}];`;
if (!/\/\* trained weights:[^\n]*\nAI_WEIGHTS=\[[^\]]*\];/.test(s)) throw new Error('weights marker not found');
s = s.replace(/\/\* trained weights:[^\n]*\nAI_WEIGHTS=\[[^\]]*\];/, block);
fs.writeFileSync(indexPath, s);
console.log('embedded', rounded.length, 'weights, bytes', block.length);
