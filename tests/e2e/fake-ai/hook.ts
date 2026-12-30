import { basename, join } from 'node:path';
import { utilityProcess } from 'electron';

// Electron runs this file before the application, which needs no code for tests this way.

const start = utilityProcess.fork.bind(utilityProcess);
utilityProcess.fork = (path, ...rest) =>
  start(basename(path) === 'ai.js' ? join(__dirname, 'process.cjs') : path, ...rest);
