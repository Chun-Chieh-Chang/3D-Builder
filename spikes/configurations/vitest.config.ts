import base from '../../vitest.config';
export default { ...base, test: { ...(base as { test?: object }).test, include: ['spikes/configurations/*.test.ts'] } };
