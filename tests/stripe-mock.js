// A pretend Stripe holding a few customers, for the Worker and browser tests.
const PRODUCT = 'prod_pro';
const now = () => Math.floor(Date.now() / 1000);

function mockStripe() {
  const customers = {}, sessions = {};
  let n = 0;
  const api = { down: false, calls: [] };

  api.addCustomer = (id, { email = 'pat@example.com', last4 = '4242', type = 'card', status = 'active', product = PRODUCT, prefix = 'AB12CD34', ageSeconds = 0 } = {}) => {
    const pm = type === 'card' ? { type, card: { last4 } } : { type, [type]: { email } };
    customers[id] = { id, email, invoice_prefix: prefix, invoice_settings: { default_payment_method: null },
      subs: [{ id: 'sub_' + id, status, created: now() - ageSeconds, default_payment_method: pm, items: { data: [{ price: { product } }] } }] };
  };
  api.newCheckout = (customer = 'cus_new' + ++n, { ageSeconds = 0, payment = 'paid', state = 'complete', ...rest } = {}) => {
    api.addCustomer(customer, { email: customer + '@example.com', ageSeconds, ...rest });
    const id = 'cs_live_' + customer.replace('_', '') + '0000000000';
    sessions[id] = { id, status: state, payment_status: payment, customer };
    return id;
  };
  api.customer = (id) => customers[id];
  api.setStatus = (customer, status) => { customers[customer].subs[0].status = status; };

  api.fetch = async (url, init) => {
    const u = new URL(url);
    api.calls.push({ path: u.pathname, auth: init.headers.Authorization, method: init.method || 'GET' });
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
    if (api.down) return reply({ error: {} }, 500);
    const path = u.pathname.replace('/v1/', '');
    if (path.startsWith('checkout/sessions/')) {
      const s = sessions[path.split('/')[2]];
      return s ? reply({ ...s, subscription: customers[s.customer].subs[0] }) : reply({ error: {} }, 404);
    }
    if (path === 'customers') return reply({ data: Object.values(customers).filter((c) => c.email === u.searchParams.get('email')).map(({ id, email }) => ({ id, email })) });
    if (path === 'subscriptions') {
      const c = customers[u.searchParams.get('customer')];
      return reply({ data: c ? c.subs.map((s) => ({ ...s, customer: c })) : [] });
    }
    return reply({ error: {} }, 404);
  };
  api.addCustomer('cus_pat');
  return api;
}
module.exports = { mockStripe, PRODUCT };
