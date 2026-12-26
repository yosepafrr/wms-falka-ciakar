import { lazy } from 'react';
import { createBrowserRouter, Navigate, Outlet } from 'react-router';
import { RequireProfile } from '@/features/auth/RequireProfile';
import { RequireManagement } from '@/features/auth/RequireManagement';
import {
  RequirePic,
  RequireProduction,
  RequireSeller,
  RequireWarehouse,
} from '@/features/auth/RequireRole';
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
                element: <RequireWarehouse />,
                children: [
                  {
                    path: 'orders',
                    Component: lazy(async () => ({
                      default: (await import('@/features/orders/OrdersPage'))
                        .OrdersPage,
                    })),
                  },
                  {
                    path: 'wms/picking-list',
                    Component: lazy(async () => ({
                      default: (
                        await import('@/features/print-lists/PickingListPage')
                      ).PickingListPage,
                    })),
                  },
                  // Alamat lama tetap berfungsi.
                  {
                    path: 'packing',
                    element: <Navigate replace to="/wms/packing" />,
                  },
                  {
                    path: 'production',
                    element: <Navigate replace to="/wms/production" />,
                  },
                  {
                    path: 'stock',
                    element: <Navigate replace to="/wms/stock" />,
                  },
                ],
              },
              {
                element: <RequireProduction />,
                children: [
                  {
                    path: 'wms',
                    Component: lazy(async () => ({
                      default: (await import('@/features/wms/WmsLayout'))
                        .WmsLayout,
                    })),
                    children: [
                      {
                        path: 'production',
                        Component: lazy(async () => ({
                          default: (
                            await import('@/features/production/ProductionPage')
                          ).ProductionPage,
                        })),
                      },
                      {
                        element: <RequireWarehouse />,
                        children: [
                          {
                            index: true,
                            element: <Navigate replace to="/wms/packing" />,
                          },
                          {
                            path: 'packing',
                            Component: lazy(async () => ({
                              default: (
                                await import('@/features/packing/PackingPage')
                              ).PackingPage,
                            })),
                          },
                          {
                            path: 'stock',
                            Component: lazy(async () => ({
                              default: (
                                await import('@/features/stock/StockPage')
                              ).StockPage,
                            })),
                          },
                          {
                            path: 'returns',
                            Component: lazy(async () => ({
                              default: (
                                await import('@/features/returns/ReturnsPage')
                              ).ReturnsPage,
                            })),
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
              {
                element: <RequireProduction sewingOnly />,
                children: [
                  {
                    path: 'wms/cutting-list',
                    Component: lazy(async () => ({
                      default: (
                        await import('@/features/print-lists/CuttingListPage')
                      ).CuttingListPage,
                    })),
                  },
                  {
                    path: 'wms/sewing-list',
                    Component: lazy(async () => ({
                      default: (
                        await import('@/features/print-lists/SewingListPage')
                      ).SewingListPage,
                    })),
                  },
                ],
              },
              {
                element: <RequirePic role="pic_hanca" />,
                children: [
                  {
                    path: 'hanca',
                    Component: lazy(async () => ({
                      default: (await import('@/features/hanca/HancaHomePage'))
                        .HancaHomePage,
                    })),
                  },
                  {
                    path: 'hanca/:stage',
                    Component: lazy(async () => ({
                      default: (await import('@/features/hanca/HancaStagePage'))
                        .HancaStagePage,
                    })),
                  },
                ],
              },
              {
                element: <RequirePic role="pic_finishing" />,
                children: [
                  {
                    path: 'finishing',
                    Component: lazy(async () => ({
                      default: (
                        await import('@/features/finishing/FinishingHomePage')
                      ).FinishingHomePage,
                    })),
                  },
                  {
                    path: 'finishing/:stage',
                    Component: lazy(async () => ({
                      default: (
                        await import('@/features/finishing/FinishingStagePage')
                      ).FinishingStagePage,
                    })),
                  },
                ],
              },
              {
                element: <RequireSeller />,
                children: [
                  {
                    path: 'seller',
                    Component: lazy(async () => ({
                      default: (
                        await import('@/features/seller/SellerOrdersPage')
                      ).SellerOrdersPage,
                    })),
                  },
                  {
                    path: 'seller/stock',
                    Component: lazy(async () => ({
                      default: (
                        await import('@/features/seller/SellerStockPage')
                      ).SellerStockPage,
                    })),
                  },
                  {
                    path: 'seller/products',
                    Component: lazy(async () => ({
                      default: (
                        await import('@/features/seller/SellerProductsPage')
                      ).SellerProductsPage,
                    })),
                  },
                  {
                    path: 'seller/returns',
                    Component: lazy(async () => ({
                      default: (
                        await import('@/features/seller/SellerReturnsPage')
                      ).SellerReturnsPage,
                    })),
                  },
                ],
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
                    path: 'team',
                    Component: lazy(async () => ({
                      default: (await import('@/features/team/TeamPage'))
                        .TeamPage,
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
                    path: 'sellers',
                    Component: lazy(async () => ({
                      default: (
                        await import('@/features/seller/SellerStoresPage')
                      ).SellerStoresPage,
                    })),
                  },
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
