/**
 * ADR 0334: connectors with every size drawn at random from what the standard allows (ends of the ranges included): each is one valid solid and measures
 * what was asked. Those with a thread are in `luer-thread-fuzz.test.ts`, which needs a WASM heap of its own (AGENTS.md §3.5).
 */
import { expect, it } from 'vitest';
import { luerFuzz } from '../support/luerFuzz';

const done = luerFuzz(['B.1', 'B.2', 'B.6', 'C.1', 'C.2', 'C.3', 'C.5'], 18);
it('126 different sets of sizes were rebuilt and measured', () => expect(new Set(done).size).toBe(126));
