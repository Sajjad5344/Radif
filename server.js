/* ردیف — ورودی سرور: فقط ساخت اپ و شنوندهٔ پورت */

const { createApp } = require('./lib/app');

const app = createApp();
const port = process.env.PORT || 3000;

app.listen(port, '0.0.0.0', () => {
  console.log('Radif server running on http://localhost:' + port);
});
