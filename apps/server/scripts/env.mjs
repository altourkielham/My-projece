// Reads the private settings file next to the project, if there is one, before the server starts. Values already set win.
import { existsSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const file = fileURLToPath(new URL('../../../.env', import.meta.url)); if (existsSync(file)) process.loadEnvFile(file);
