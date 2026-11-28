const fs = require('fs');
const path = require('path');

const cssPath = path.resolve(__dirname, '../src/app/globals.css');
let css = fs.readFileSync(cssPath, 'utf8');

const rule = `
@media (max-width: 960px) {
  .enrollment-two-col {
    display: flex !important;
    flex-direction: column !important;
    gap: 1.25rem !important;
  }
  .enrollment-two-col .face-enrollment-terminal {
    order: -1 !important;
  }
}
`;

if (!css.includes('.enrollment-two-col .face-enrollment-terminal {')) {
  css += rule;
  fs.writeFileSync(cssPath, css, 'utf8');
  console.log('Added mobile ordering rule for enrollment-two-col!');
} else {
  console.log('Rule already exists.');
}
