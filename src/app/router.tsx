import { lazy } from 'react';
import { createBrowserRouter, Outlet } from 'react-router';
import { RequireProfile } from '@/features/auth/RequireProfile';
import { RouteErrorBoundary } from './RouteErrorBoundary';

export const router = createBrowserRouter([
  {
    Component: Outlet,
    ErrorBoundary: RouteErrorBoundary,
    children: [
      {
        Component: RequireProfile,
        children: [
          {
            Component: lazy(async () => ({
              default: (await import('./DashboardLayout')).DashboardLayout,
            })),
            children: [
              {
                index: true,
                Component: lazy(async () => ({
                  default: (await import('@/features/dashboard/DashboardPage'))
                    .DashboardPage,
                })),
              },
              {
                path: 'marketplace-stores',
                Component: lazy(async () => ({
                  default: (
                    await import('@/features/marketplace-stores/MarketplaceStoresPage')
                  ).MarketplaceStoresPage,
                })),
              },
              {
                path: 'products',
                Component: lazy(async () => ({
                  default: (
                    await import('@/features/products/ProductManagementPage')
                  ).ProductManagementPage,
                })),
              },
            ],
          },
        ],
      },
      {
        path: 'login',
        Component: lazy(async () => ({
          default: (await import('@/features/auth/LoginPage')).LoginPage,
        })),
      },
      {
        path: 'access-denied',
        Component: lazy(async () => ({
          default: (await import('./AccessDeniedPage')).AccessDeniedPage,
        })),
      },
      {
        path: '*',
        Component: lazy(async () => ({
          default: (await import('./NotFoundPage')).NotFoundPage,
        })),
      },
    ],
  },
]);
