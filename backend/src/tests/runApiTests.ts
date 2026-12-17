import { pool } from '../config/db';
import { runPhase1ApiTests } from './phase1ApiTest';
import { runPhase2aCategoriesTests } from './phase2aCategoriesApiTest';

async function runAllApiTests(): Promise<void> {
  try {
    console.log('=== Running Phase 1 API Tests ===');
    await runPhase1ApiTests(false);
    console.log('\n=== Running Phase 2A Categories API Tests ===');
    await runPhase2aCategoriesTests(false);
    console.log('\nALL API TEST SUITES PASSED.');
  } finally {
    await pool.end().catch(() => {});
  }
}

runAllApiTests().catch((err) => {
  console.error('API test suite failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
