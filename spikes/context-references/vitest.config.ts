import base from '../../vitest.config';
export default { ...base, test: { ...(base as { test?: object }).test, include: ['spikes/context-references/*.test.ts'] } };
