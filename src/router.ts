import { createRouter, createWebHistory } from 'vue-router';
import { useAuth } from '@/lib/auth';

// Clean URLs (/collections). On the server, public/.htaccess sends every path to index.html.
const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue'), meta: { public: true } },
    // Target of invitation and password-reset emails — open to anyone holding a valid link.
    { path: '/set-password', name: 'set-password', component: () => import('@/views/SetPasswordView.vue'), meta: { public: true, standalone: true } },
    { path: '/', redirect: '/collections' },
    { path: '/collections', name: 'collections', component: () => import('@/views/CollectionsView.vue') },
    { path: '/collections/:id', name: 'collection', component: () => import('@/views/CollectionEditView.vue'), props: true },
    { path: '/updates', name: 'updates', component: () => import('@/views/UpdatesView.vue') },
    { path: '/updates/:id', name: 'update', component: () => import('@/views/UpdateEditView.vue'), props: true },
    { path: '/stock', name: 'stock', component: () => import('@/views/StockView.vue') },
    { path: '/orders', name: 'orders', component: () => import('@/views/OrdersView.vue') },
    { path: '/orders/:id', name: 'order', component: () => import('@/views/OrderView.vue'), props: true },
    { path: '/users', name: 'users', component: () => import('@/views/UsersView.vue') },
    { path: '/settings', name: 'settings', component: () => import('@/views/SettingsView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/collections' },
  ],
});

router.beforeEach(async (to) => {
  const { init, isAdmin } = useAuth();
  await init();
  if (to.meta.standalone) return true;
  if (to.meta.public) return isAdmin.value ? { name: 'collections' } : true;
  return isAdmin.value ? true : { name: 'login', query: { redirect: to.fullPath } };
});

export default router;
