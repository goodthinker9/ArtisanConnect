import { pool } from '../config/db';
import { runPhase1ApiTests } from './phase1ApiTest';
import { runPhase2aCategoriesTests } from './phase2aCategoriesApiTest';
import { runPhase2bAdminArtisanVerificationsTests } from './phase2bAdminArtisanVerificationsApiTest';
import { runPhase2bArtisanDocumentsTests } from './phase2bArtisanDocumentsApiTest';
import { runPhase2bArtisanProfileTests } from './phase2bArtisanProfileApiTest';
import { runPhase2bArtisanReviewsTests } from './phase2bArtisanReviewsApiTest';
import { runPhase2cArtisanProductsTests } from './phase2cArtisanProductsApiTest';
import { runPhase2cAdminProductModerationTests } from './phase2cAdminProductModerationApiTest';
import { runPhase2cPublicArtisansTests } from './phase2cPublicArtisansApiTest';
import { runPhase2cPublicProductsTests } from './phase2cPublicProductsApiTest';
import { runPhase3AdminOrdersTests } from './phase3AdminOrdersApiTest';
import { runPhase3AdminPaymentsTests } from './phase3AdminPaymentsApiTest';
import { runPhase3AdminPaymentRefundTests } from './phase3AdminPaymentRefundApiTest';
import { runPhase3AdminDeliveriesTests } from './phase3AdminDeliveriesApiTest';
import { runPhase3CustomerCartTests } from './phase3CustomerCartApiTest';
import { runPhase3CustomerOrdersTests } from './phase3CustomerOrdersApiTest';
import { runPhase3CustomerPaymentsTests } from './phase3CustomerPaymentsApiTest';
import { runPhase3ArtisanFulfillmentTests } from './phase3ArtisanFulfillmentApiTest';
import { runPhase4NotificationsTests } from './phase4NotificationsApiTest';
import { runPhase4NotificationFunctionsTests } from './phase4NotificationFunctionsTest';
import { runPhase5DevicePushTokensTests } from './phase5DevicePushTokensApiTest';

async function runAllApiTests(): Promise<void> {
  try {
    console.log('=== Running Phase 1 API Tests ===');
    await runPhase1ApiTests(false);
    console.log('\n=== Running Phase 2A Categories API Tests ===');
    await runPhase2aCategoriesTests(false);
    console.log('\n=== Running Phase 2B Artisan Profile API Tests ===');
    await runPhase2bArtisanProfileTests(false);
    console.log('\n=== Running Phase 2B Artisan Documents API Tests ===');
    await runPhase2bArtisanDocumentsTests(false);
    console.log('\n=== Running Phase 2B Artisan Reviews API Tests ===');
    await runPhase2bArtisanReviewsTests(false);
    console.log('\n=== Running Phase 2B Admin Artisan Verifications API Tests ===');
    await runPhase2bAdminArtisanVerificationsTests(false);
    console.log('\n=== Running Phase 2C Artisan Products API Tests ===');
    await runPhase2cArtisanProductsTests(false);
    console.log('\n=== Running Phase 2C Admin Product Moderation API Tests ===');
    await runPhase2cAdminProductModerationTests(false);
    console.log('\n=== Running Phase 2C Public Artisans API Tests ===');
    await runPhase2cPublicArtisansTests(false);
    console.log('\n=== Running Phase 2C Public Products API Tests ===');
    await runPhase2cPublicProductsTests(false);
    console.log('\n=== Running Phase 3 Admin Orders API Tests ===');
    await runPhase3AdminOrdersTests(false);
    console.log('\n=== Running Phase 3 Admin Payments API Tests ===');
    await runPhase3AdminPaymentsTests(false);
    console.log('\n=== Running Phase 3 Admin Payment Refund API Tests ===');
    await runPhase3AdminPaymentRefundTests(false);
    console.log('\n=== Running Phase 3 Admin Deliveries API Tests ===');
    await runPhase3AdminDeliveriesTests(false);
    console.log('\n=== Running Phase 3 Customer Cart API Tests ===');
    await runPhase3CustomerCartTests(false);
    console.log('\n=== Running Phase 3 Customer Orders API Tests ===');
    await runPhase3CustomerOrdersTests(false);
    console.log('\n=== Running Phase 3 Customer Payments & Chapa Webhook API Tests ===');
    await runPhase3CustomerPaymentsTests(false);
    console.log('\n=== Running Phase 3 Artisan Fulfillment API Tests ===');
    await runPhase3ArtisanFulfillmentTests(false);
    console.log('\n=== Running Phase 4 Notification API Tests ===');
    await runPhase4NotificationsTests(false);
    console.log('\n=== Running Phase 4 Notification Functions Tests ===');
    await runPhase4NotificationFunctionsTests(false);
    console.log('\n=== Running Phase 5 Device Push Token API Tests ===');
    await runPhase5DevicePushTokensTests(false);
    console.log('\nALL API TEST SUITES PASSED.');
  } finally {
    await pool.end().catch(() => {});
  }
}

runAllApiTests().catch((err) => {
  console.error('API test suite failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
