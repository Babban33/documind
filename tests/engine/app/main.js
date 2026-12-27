// Runs the inference engine in a utility process and prints one JSON report.
// Usage: electron tests/engine/app/main.js --request=<base64 JSON>
import { join } from 'node:path';
import { app, utilityProcess } from 'electron';

const argument = process.argv.find((value) => value.startsWith('--request='));
const { gpu, steps } = JSON.parse(Buffer.from(argument.slice(10), 'base64').toString());

function startWorker() {
  const child = utilityProcess.fork(join(import.meta.dirname, 'worker.js'), [], { stdio: 'pipe' });
  let log = '';
  child.stdout.on('data', (data) => (log += data));
  child.stderr.on('data', (data) => (log += data));
  const exited = new Promise((resolve) => child.once('exit', resolve));

  const call = (message) =>
    new Promise((resolve) => {
      const finish = (result) => {
        child.off('message', finish);
        resolve(result);
      };
      child.once('message', finish);
      void exited.then((code) => finish({ error: `The process exited with code ${code}` }));
      child.postMessage(message);
    });

  return { child, call, exited, log: () => log };
}

async function run() {
  const report = { packaged: app.isPackaged, results: {} };
  let worker = startWorker();
  report.results.init = await worker.call({ type: 'init', gpu });

  for (const step of report.results.init.error ? [] : steps) {
    if (step.type === 'kill') {
      process.kill(worker.child.pid, 'SIGKILL');
      await worker.exited;
      worker = startWorker();
      report.results.restart = await worker.call({ type: 'init', gpu });
    } else {
      report.results[step.name ?? step.type] = await worker.call(step);
    }
  }

  report.log = worker.log().slice(-4000);
  process.stdout.write(`\nREPORT:${JSON.stringify(report)}\n`, () => app.exit(0));
}

// Electron waits for this module to finish before it is ready, so do not await at the top level.
void app.whenReady().then(run);
