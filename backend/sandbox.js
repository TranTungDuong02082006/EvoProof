import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { probeCommand } from './verify.js';
import { promisify } from 'node:util';

const exec = promisify(execFile);

export function createSandboxProbe(image, { runtime = 'runsc' } = {}) {
  if (!/^[a-zA-Z0-9./:_-]+@sha256:[a-f0-9]{64}$/.test(image ?? '')) {
    throw new Error('EVO_VERIFIER_IMAGE must pin an OCI image digest with Node 24+');
  }
  if (!['runsc', 'runc'].includes(runtime)) {
    throw new Error('Unsupported sandbox runtime');
  }
  return async ({ directory, probe, timeoutMs, payment }) => {
    const command = probeCommand('/snapshot', probe, payment);
    const name = `evoproof-${randomUUID()}`;
    try {
      const { stdout } = await exec('docker', [
        'run', '--rm', '--pull=never', '--name', name, `--runtime=${runtime}`, '--network=none',
        '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges=true',
        '--memory=128m', '--cpus=1', '--pids-limit=32', '--user=65534:65534',
        '--mount', `type=bind,src=${directory},dst=/snapshot,readonly`,
        '--mount', `type=bind,src=${command.file},dst=/probes.mjs,readonly`,
        '--entrypoint=node', image, '/probes.mjs', ...command.args,
      ], { timeout: timeoutMs, maxBuffer: 8192 });
      return JSON.parse(stdout);
    } finally {
      // Docker can have created the container before the client process timed out.
      await exec('docker', ['rm', '-f', name], { timeout: 2000 }).catch(() => {});
    }
  };
}
