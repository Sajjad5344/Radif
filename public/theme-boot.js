/* اعمال تم پیش از رندر اول — به‌جای اسکریپت inline تا CSP بدون unsafe-inline ممکن شود */
document.documentElement.dataset.theme = localStorage.getItem('radif_theme') || 'light';
