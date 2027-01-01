/** ADR 0334: as `luer-fuzz.test.ts`, for the connectors with a thread (about 10 MB of WASM heap each, AGENTS.md §3.5). */
import { expect, it } from 'vitest';
import { luerFuzz } from '../support/luerFuzz';

const done = luerFuzz(['B.3', 'B.5', 'C.4', 'C.6'], 8);
it('32 different sets of sizes were rebuilt and measured', () => expect(new Set(done).size).toBe(32));
