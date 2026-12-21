import { lazy } from 'react';
import { createBrowserRouter, Outlet } from 'react-router';
import { RequireProfile } from '@/features/auth/RequireProfile';
import { RequireManagement } from '@/features/auth/RequireManagement';
import { LoadingState } from './LoadingState';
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
                path: 'orders',
                Component: lazy(async () => ({
                  default: (await import('@/features/orders/OrdersPage'))
                    .OrdersPage,
                })),
              },
              {
                path: 'stock',
                Component: lazy(async () => ({
                  default: (await import('@/features/stock/StockPage'))
                    .StockPage,
                })),
              },
              {
                element: <RequireManagement />,
                children: [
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
                  {
                    path: 'products/marketplace/:productId',
                    Component: lazy(async () => ({
                      default: (
                        await import('@/features/products/CatalogProductPage')
                      ).CatalogProductPage,
                    })),
                  },
                ],
              },
              {
                element: <RequireManagement superAdminOnly />,
                children: [
                  {
                    path: 'users',
                    Component: lazy(async () => ({
                      default: (
                        await import('@/features/users/UserManagementPage')
                      ).UserManagementPage,
                    })),
                  },
                ],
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
        path: 'register',
        Component: lazy(async () => ({
          default: (await import('@/features/auth/LoginPage')).RegisterPage,
        })),
      },
      {
        path: 'auth/confirm-email',
        Component: lazy(async () => ({
          default: (await import('@/features/auth/LoginPage'))
            .EmailConfirmationPage,
        })),
      },
      {
        path: 'auth/google',
        HydrateFallback: LoadingState,
        lazy: async () => ({
          loader: (await import('@/features/auth/google-callback'))
            .completeGoogleSignIn,
        }),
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
