// Puts the app screens (shared with the phone) inside the desktop program, with the desktop version number.
const fs = require('fs'), path = require('path');
const from = path.join(__dirname, '..', 'docs'), to = path.join(__dirname, 'app');
fs.rmSync(to, {recursive: true, force: true});
fs.mkdirSync(to);
for (const f of ['index.html', 'fonts.css', 'style.css', 'data.js', 'app.js']) fs.copyFileSync(path.join(from, f), path.join(to, f));
const v = JSON.parse(fs.readFileSync(path.join(from, 'version.json')));
v.version = require('./package.json').version;
fs.writeFileSync(path.join(to, 'version.json'), JSON.stringify(v));
