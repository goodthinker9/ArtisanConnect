import cors from 'cors';
import express, { Express, Request, Response } from 'express';
import helmet from 'helmet';

import { checkDbHealth } from './config/db';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { AppError } from './utils/errors';
import { addressesRouter } from './modules/addresses/addresses.routes';
import { adminOrdersRouter } from './modules/admin/adminOrders.routes';
import { adminDeliveriesRouter } from './modules/admin/adminDeliveries.routes';
import { createAdminPaymentsRouter } from './modules/admin/adminPayments.routes';
import { artisanVerificationsRouter } from './modules/admin/artisanVerifications.routes';
import { productModerationRouter } from './modules/admin/productModeration.routes';
import { artisanDocumentsRouter } from './modules/artisans/artisanDocuments.routes';
import { artisanFulfillmentRouter } from './modules/artisans/artisanFulfillment.routes';
import { artisanProductsRouter } from './modules/artisans/artisanProducts.routes';
import { artisansRouter, publicArtisansRouter } from './modules/artisans/artisans.routes';
import { authRouter } from './modules/auth/auth.routes';
import { cartRouter } from './modules/cart/cart.routes';
import { ordersRouter } from './modules/orders/orders.routes';
import {
  createPaymentsRouter,
  createWebhooksRouter,
} from './modules/payments/payments.routes';
import { PaymentsServiceDeps } from './modules/payments/payments.service';
import {
  categoriesAdminRouter,
  categoriesPublicRouter,
} from './modules/categories/categories.routes';
import { publicProductsRouter } from './modules/products/products.routes';
import { usersRouter } from './modules/users/users.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';

export interface CreateAppOptions {
  paymentsDeps?: PaymentsServiceDeps;
}

export function createApp(options?: CreateAppOptions): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (env.allowedOrigins.length === 0 && env.NODE_ENV !== 'production') {
          callback(null, true);
          return;
        }
        if (env.allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new AppError(403, 'CORS_FORBIDDEN', 'Origin not allowed by CORS policy.'));
      },
      credentials: true,
    })
  );

  // Mount Chapa webhook raw-body route BEFORE global express.json() so HMAC-SHA256
  // signature verification runs against the exact raw HTTP request bytes.
  app.use('/api/v1/webhooks', createWebhooksRouter(options?.paymentsDeps));

  app.use(express.json({ limit: '100kb' }));

  app.get('/health', async (_req: Request, res: Response) => {
    try {
      const dbOk = await checkDbHealth();
      if (!dbOk) {
        res.status(503).json({
          status: 'degraded',
          service: 'artisanconnect-backend',
          database: 'unreachable',
          timestamp: new Date().toISOString(),
        });
        return;
      }

      res.status(200).json({
        status: 'ok',
        service: 'artisanconnect-backend',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: 'degraded',
        service: 'artisanconnect-backend',
        database: 'unreachable',
        timestamp: new Date().toISOString(),
      });
    }
  });

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/users', usersRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/addresses', addressesRouter);
  app.use('/api/v1/cart', cartRouter);
  app.use('/api/v1/orders', ordersRouter);
  app.use('/api/v1/payments', createPaymentsRouter(options?.paymentsDeps));
  app.use('/api/v1/artisans/me/documents', artisanDocumentsRouter);
  app.use('/api/v1/artisans/me/orders', artisanFulfillmentRouter);
  app.use('/api/v1/artisans/me/products', artisanProductsRouter);
  app.use('/api/v1/artisans', publicArtisansRouter);
  app.use('/api/v1/artisans', artisansRouter);
  app.use('/api/v1/categories', categoriesPublicRouter);
  app.use('/api/v1/products', publicProductsRouter);
  app.use('/api/v1/admin/categories', categoriesAdminRouter);
  app.use('/api/v1/admin/artisans/verifications', artisanVerificationsRouter);
  app.use('/api/v1/admin/products', productModerationRouter);
  app.use('/api/v1/admin/orders', adminOrdersRouter);
  app.use('/api/v1/admin/deliveries', adminDeliveriesRouter);
  app.use('/api/v1/admin/payments', createAdminPaymentsRouter(options?.paymentsDeps));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
