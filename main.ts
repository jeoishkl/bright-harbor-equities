// Grader entrypoint (program/v1, no network, no secrets): copy the
// bind-by-receipt file to /output/PREDICTED.json as the brief requires.
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('/output', { recursive: true });
copyFileSync(new URL('./PREDICTED.json', import.meta.url), '/output/PREDICTED.json');
console.log('PREDICTED.json copied to /output');
