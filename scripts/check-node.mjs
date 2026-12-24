// Friendly message instead of a cryptic crash on an old Node.js.
const [a, b] = process.versions.node.split('.').map(Number);
if (a < 22 || (a === 22 && b < 13)) { console.error(`\n  نسخة Node.js لديك ${process.versions.node}، والمطلوب 22.13 أو أحدث.\n  نزّل النسخة LTS من https://nodejs.org ثم أعد المحاولة.\n`); process.exit(1); }
