import { createApp } from 'vue';
import App from './App.vue';
import router from './router';
import './styles.css';
import { applyBranding, loadBranding } from './lib/branding';

// Cached branding straight away, fresh settings from the database in the background.
applyBranding();
loadBranding().then(applyBranding);

createApp(App).use(router).mount('#app');
