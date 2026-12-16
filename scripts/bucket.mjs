// How the release scripts write to the download bucket: the AWS CLI, which
// every GitHub runner carries, so the job holding the upload key installs no
// dependency. See contributing/releasing.md.
import { spawn } from 'node:child_process';

const devNull = process.platform === 'win32' ? 'NUL' : '/dev/null';

/**
 * One object into the bucket, from a file on disk. The CLI is given the upload
 * key and nothing else of this process's environment beside PATH and HOME, so
 * it reads no profile of whoever runs it.
 *
 * The two checksum settings tell the CLI to send a checksum only where the API
 * requires one. By default it sends one Hetzner's Object Storage may not know.
 */
export function bucketOf({ bucket, endpoint, region, accessKey, secretKey }) {
  for (const [name, value] of Object.entries({
    bucket,
    endpoint,
    region,
    accessKey,
    secretKey,
  })) {
    if (!value) throw new Error(`the upload needs ${name}`);
  }

  return {
    bucket,
    put(key, path) {
      const args = [
        's3api',
        'put-object',
        '--endpoint-url',
        endpoint,
        '--bucket',
        bucket,
        '--key',
        key,
        '--body',
        path,
      ];
      return new Promise((done, failed) => {
        const run = spawn('aws', args, {
          stdio: ['ignore', 'ignore', 'inherit'],
          env: {
            PATH: process.env['PATH'],
            HOME: process.env['HOME'],
            AWS_ACCESS_KEY_ID: accessKey,
            AWS_SECRET_ACCESS_KEY: secretKey,
            AWS_DEFAULT_REGION: region,
            AWS_CONFIG_FILE: devNull,
            AWS_SHARED_CREDENTIALS_FILE: devNull,
            AWS_PAGER: '',
            AWS_REQUEST_CHECKSUM_CALCULATION: 'when_required',
            AWS_RESPONSE_CHECKSUM_VALIDATION: 'when_required',
          },
        });
        run.on('error', failed);
        run.on('close', (status) => {
          if (status === 0) done();
          else failed(new Error(`writing ${key} failed with status ${status}`));
        });
      });
    },
  };
}

/** The bucket the environment of a workflow job names. */
export function bucketFromEnvironment(environment = process.env) {
  return bucketOf({
    bucket: environment['ELEK_IO_DOWNLOAD_BUCKET'],
    endpoint: environment['ELEK_IO_DOWNLOAD_ENDPOINT'],
    region: environment['ELEK_IO_DOWNLOAD_REGION'],
    accessKey: environment['AWS_ACCESS_KEY_ID'],
    secretKey: environment['AWS_SECRET_ACCESS_KEY'],
  });
}
