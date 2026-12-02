const { createClient } = await import(
  "https://" + "cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm"
);

if (!window.ERP_CONFIG?.SUPABASE_URL || !window.ERP_CONFIG?.SUPABASE_ANON_KEY) {
  document.body.innerHTML = '<div style="padding:30px;font-family:Arial"><h2>Configuration required</h2><p>Copy config.example.js to config.js and enter your Supabase URL and anon key.</p></div>';
  throw new Error("Missing ERP_CONFIG");
}

const supabase = createClient(window.ERP_CONFIG.SUPABASE_URL, window.ERP_CONFIG.SUPABASE_ANON_KEY);

const state = { user: null, profile: null, page: "dashboard", entering: false };
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = n => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => new Date().toISOString().slice(0, 7) + "-01";

async function init() {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) await enter(session.user);
    else showLogin();
  } catch (err) {
    console.error("Init error:", err);
    showLogin();
  }

  supabase.auth.onAuthStateChange(async (event, session) => {
    if (event === "SIGNED_IN" && session?.user) await enter(session.user);
    else if (event === "SIGNED_OUT") showLogin();
  });
}

function showLogin() {
  state.user = null;
  state.profile = null;
  state.entering = false;
  if ($("#loginView")) $("#loginView").hidden = false;
  if ($("#erpView")) $("#erpView").hidden = true;
}

async function enter(user) {
  if (state.entering || (state.user?.id === user.id && !$("#erpView")?.hidden)) return;
  state.entering = true;

  try {
    state.user = user;
    if ($("#loginView")) $("#loginView").hidden = true;
    if ($("#erpView")) $("#erpView").hidden = false;
    if ($("#userBadge")) $("#userBadge").textContent = user.email || "User";
    if ($("#loginMsg")) $("#loginMsg").textContent = "";

    loadPage("dashboard");

    supabase.from("profiles").select("id,full_name,email,is_active").eq("id", user.id).maybeSingle()
      .then(({ data: profile }) => {
        if (profile) {
          state.profile = profile;
          if ($("#userBadge")) $("#userBadge").textContent = profile.full_name || user.email || "User";
        }
      });
  } finally {
    state.entering = false;
  }
}

$("#loginForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  $("#loginMsg").textContent = "Signing in...";
  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: $("#email").value.trim(),
      password: $("#password").value
    });
    if (error) {
      $("#loginMsg").textContent = error.message;
      return;
    }
    if (data?.user) {
      $("#loginMsg").textContent = "Login successful. Loading ERP...";
      await enter(data.user);
    }
  } catch (err) {
    $("#loginMsg").textContent = err.message || "Unable to sign in.";
  }
});

if ($("#logoutBtn")) {
  $("#logoutBtn").onclick = async () => {
    await supabase.auth.signOut();
    showLogin();
  };
}
if ($("#menuBtn")) $("#menuBtn").onclick = () => $("#sidebar")?.classList.toggle("open");
document.querySelectorAll("[data-page]").forEach(b => (b.onclick = () => loadPage(b.dataset.page)));

async function loadPage(page) {
  state.page = page;
  $("#sidebar")?.classList.remove("open");
  const pages = {
    dashboard, customers, products, forecast, orders,
    production, daily, entry, stock, delivery,
    dispatch, approvals, reports, audit, admin
  };
  if (!pages[page]) {
    $("#content").innerHTML = `<div class="card"><h2>Page Not Found</h2><p>No handler for "${esc(page)}"</p></div>`;
    return;
  }
  $("#content").innerHTML = '<div class="card">Loading...</div>';
  try {
    await pages[page]();
  } catch (e) {
    $("#content").innerHTML = `<div class="card"><h2>Error</h2><p style="color:#b42318">${esc(e.message)}</p></div>`;
  }
}

function shell(title, sub = "", actionBtn = "") {
  return `<div class="page-head"><div><h1>${title}</h1><p class="muted">${sub}</p></div><div>${actionBtn}</div></div>`;
}

function table(rows, cols) {
  if (!rows?.length) return '<div class="empty">No records found.</div>';
  return `<div class="table-wrap"><table class="table"><thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${cols.map(c => `<td>${c.render ? c.render(r) : esc(r[c.key])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

async function nextNo(seqCode, fallbackPrefix) {
  const { data, error } = await supabase.rpc("next_document_no", { p_sequence_code: seqCode });
  if (!error && data) return data;
  return `${fallbackPrefix}-${Date.now().toString().slice(-6)}`;
}

async function fetchOptions(tableName, labelFn, orderCol = "created_at") {
  const { data } = await supabase.from(tableName).select("*").order(orderCol, { ascending: true }).limit(200);
  return (data || []).map(r => `<option value="${r.id}">${esc(labelFn(r))}</option>`).join("");
}

function formStyle() {
  return `display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:12px`;
}
function field(label, inputHtml) {
  return `<label style="display:block;font-size:12px;font-weight:600;color:#33415c">${label}<div style="margin-top:4px">${inputHtml}</div></label>`;
}
const inp = `style="width:100%;padding:9px;border:1px solid #cbd5e1;border-radius:7px"`;

// =========================================================
// 1. DASHBOARD
// =========================================================
async function dashboard() {
  $("#content").innerHTML = shell("Management Dashboard", "Live KPIs from Supabase") +
    `<div class="grid">
      <div class="card"><div class="small">Open Orders</div><div class="kpi" id="kpi-orders">...</div></div>
      <div class="card"><div class="small">Order Balance Qty</div><div class="kpi" id="kpi-bal">...</div></div>
      <div class="card"><div class="small">Available Stock</div><div class="kpi" id="kpi-stock">...</div></div>
      <div class="card"><div class="small">Today Good Production</div><div class="kpi" id="kpi-prod">...</div></div>
    </div>
    <div class="card"><h3>ERP Workflow</h3><p>Customers & Products → Forecast → Customer Order → Production Plan → Daily Plan → Production Entry (Post) → Live Stock → Delivery Plan → Dispatch (Post) → Reports</p></div>`;

  const { data: kpi } = await supabase.from("v_management_kpi").select("*").maybeSingle();
  if (kpi) {
    $("#kpi-orders").textContent = kpi.open_orders ?? 0;
    $("#kpi-bal").textContent = fmt(kpi.order_balance_qty);
    $("#kpi-stock").textContent = fmt(kpi.available_stock_qty);
    $("#kpi-prod").textContent = fmt(kpi.today_good_production);
  } else {
    const [c1, c2, c3, c4] = await Promise.all([
      supabase.from("customers").select("*", { count: "exact", head: true }),
      supabase.from("products").select("*", { count: "exact", head: true }),
      supabase.from("customer_orders").select("*", { count: "exact", head: true }),
      supabase.from("dispatches").select("*", { count: "exact", head: true })
    ]);
    $("#kpi-orders").textContent = c3.count || 0;
    $("#kpi-bal").textContent = c1.count || 0;
    $("#kpi-stock").textContent = c2.count || 0;
    $("#kpi-prod").textContent = c4.count || 0;
  }
}
// =========================================================
// 2. CUSTOMERS (DATA ENTRY + LIST)
// =========================================================
async function customers() {
  $("#content").innerHTML = shell("Customer Master", "Create and manage customers", `<button id="toggleForm" class="primary" style="width:auto">+ New Customer</button>`) +
    `<div id="formCard" class="card" style="margin-top:16px" hidden>
      <h3>Add Customer</h3>
      <form id="custForm" style="${formStyle()}">
        ${field("Customer Code *", `<input name="customer_code" required placeholder="CUST-001" ${inp}>`)}
        ${field("Customer Name *", `<input name="customer_name" required placeholder="ABC Industries" ${inp}>`)}
        ${field("Type", `<select name="customer_type" ${inp}><option value="OEM">OEM</option><option value="TIER1">Tier 1</option><option value="DOMESTIC">Domestic</option><option value="EXPORT">Export</option></select>`)}
        ${field("GSTIN", `<input name="gstin" placeholder="37AAAAA0000A1Z5" ${inp}>`)}
        ${field("Contact Person", `<input name="contact_person" ${inp}>`)}
        ${field("Phone", `<input name="phone" ${inp}>`)}
        ${field("Email", `<input name="email" type="email" ${inp}>`)}
        ${field("City", `<input name="city" ${inp}>`)}
        ${field("State", `<input name="state" value="Andhra Pradesh" ${inp}>`)}
        ${field("Address", `<input name="address" ${inp}>`)}
        <div style="grid-column:1/-1;display:flex;gap:10px;align-items:center">
          <button type="submit" class="primary" style="width:auto">Save Customer</button>
          <span id="formMsg" class="msg"></span>
        </div>
      </form>
    </div>
    <div class="toolbar"><input id="search" placeholder="Search customers..."><button id="refresh" class="primary" style="width:auto">Refresh</button></div>
    <div id="list"></div>`;

  $("#toggleForm").onclick = () => ($("#formCard").hidden = !$("#formCard").hidden);

  $("#custForm").onsubmit = async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    const { error } = await supabase.from("customers").insert([fd]);
    if (error) {
      $("#formMsg").textContent = error.message;
      return;
    }
    e.target.reset();
    $("#formCard").hidden = true;
    await run();
  };

  async function run() {
    const { data, error } = await supabase
      .from("customers")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    const term = $("#search").value.toLowerCase();
    const filtered = (data || []).filter(r => (term ? JSON.stringify(r).toLowerCase().includes(term) : true));

    $("#list").innerHTML = table(filtered, [
      { label: "Code", key: "customer_code" },
      { label: "Name", key: "customer_name" },
      { label: "Type", key: "customer_type" },
      { label: "City", key: "city" },
      { label: "Contact", key: "contact_person" },
      { label: "Phone", key: "phone" },
      { label: "Active", key: "is_active" }
    ]);
  }

  $("#refresh").onclick = run;
  $("#search").oninput = run;
  await run();
}

// =========================================================
// 3. PRODUCTS (DATA ENTRY + LIST)
// =========================================================
async function products() {
  $("#content").innerHTML = shell("Product Master", "Create and manage finished goods / components", `<button id="toggleForm" class="primary" style="width:auto">+ New Product</button>`) +
    `<div id="formCard" class="card" style="margin-top:16px" hidden>
      <h3>Add Product</h3>
      <form id="prodForm" style="${formStyle()}">
        ${field("Product Code *", `<input name="product_code" required placeholder="PRD-001" ${inp}>`)}
        ${field("Product Name *", `<input name="product_name" required placeholder="Bracket Assembly" ${inp}>`)}
        ${field("Customer Part No", `<input name="customer_part_no" ${inp}>`)}
        ${field("Product Type", `<select name="product_type" ${inp}><option value="FG">Finished Goods (FG)</option><option value="SFG">Semi-Finished (SFG)</option><option value="COMP">Component</option></select>`)}
        ${field("UOM *", `<select name="uom" ${inp}><option value="NOS">NOS</option><option value="KG">KG</option><option value="SET">SET</option><option value="MTR">MTR</option></select>`)}
        ${field("Standard Weight (kg)", `<input name="standard_weight" type="number" step="0.001" ${inp}>`)}
        <div style="grid-column:1/-1;display:flex;gap:10px;align-items:center">
          <button type="submit" class="primary" style="width:auto">Save Product</button>
          <span id="formMsg" class="msg"></span>
        </div>
      </form>
    </div>
    <div class="toolbar"><input id="search" placeholder="Search products..."><button id="refresh" class="primary" style="width:auto">Refresh</button></div>
    <div id="list"></div>`;

  $("#toggleForm").onclick = () => ($("#formCard").hidden = !$("#formCard").hidden);

  $("#prodForm").onsubmit = async e => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target));
    if (!raw.standard_weight) delete raw.standard_weight;
    const { error } = await supabase.from("products").insert([raw]);
    if (error) {
      $("#formMsg").textContent = error.message;
      return;
    }
    e.target.reset();
    $("#formCard").hidden = true;
    await run();
  };

  async function run() {
    const { data, error } = await supabase
      .from("products")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    const term = $("#search").value.toLowerCase();
    const filtered = (data || []).filter(r => (term ? JSON.stringify(r).toLowerCase().includes(term) : true));

    $("#list").innerHTML = table(filtered, [
      { label: "Code", key: "product_code" },
      { label: "Name", key: "product_name" },
      { label: "Part No", key: "customer_part_no" },
      { label: "Type", key: "product_type" },
      { label: "UOM", key: "uom" },
      { label: "Weight", key: "standard_weight" },
      { label: "Active", key: "is_active" }
    ]);
  }

  $("#refresh").onclick = run;
  $("#search").oninput = run;
  await run();
          }

// =========================================================
// 4. FORECAST PLANS (HEADER + LINE ITEM DATA ENTRY)
// =========================================================
async function forecast() {
  const [custOpts, prodOpts, autoNo] = await Promise.all([
    fetchOptions("customers", c => `${c.customer_code} - ${c.customer_name}`, "customer_name"),
    fetchOptions("products", p => `${p.product_code} - ${p.product_name}`, "product_name"),
    nextNo("FC", "FC")
  ]);

  $("#content").innerHTML = shell("Forecast Plans", "Customer monthly demand forecast", `<button id="toggleForm" class="primary" style="width:auto">+ New Forecast</button>`) +
    `<div id="formCard" class="card" style="margin-top:16px" hidden>
      <h3>Create Forecast Plan</h3>
      <form id="fcForm" style="${formStyle()}">
        ${field("Forecast No *", `<input name="forecast_no" required value="${esc(autoNo)}" ${inp}>`)}
        ${field("Customer *", `<select name="customer_id" required ${inp}><option value="">-- Select Customer --</option>${custOpts}</select>`)}
        ${field("Forecast Month *", `<input name="forecast_month" type="date" required value="${thisMonth()}" ${inp}>`)}
        ${field("Product *", `<select name="product_id" required ${inp}><option value="">-- Select Product --</option>${prodOpts}</select>`)}
        ${field("Forecast Qty *", `<input name="forecast_qty" type="number" step="0.001" required ${inp}>`)}
        ${field("Confirmed Qty", `<input name="confirmed_qty" type="number" step="0.001" value="0" ${inp}>`)}
        ${field("Remarks", `<input name="remarks" ${inp}>`)}
        <div style="grid-column:1/-1;display:flex;gap:10px;align-items:center">
          <button type="submit" class="primary" style="width:auto">Save Forecast</button>
          <span id="formMsg" class="msg"></span>
        </div>
      </form>
    </div>
    <div class="toolbar"><input id="search" placeholder="Search forecast..."><button id="refresh" class="primary" style="width:auto">Refresh</button></div>
    <div id="list"></div>`;

  $("#toggleForm").onclick = () => ($("#formCard").hidden = !$("#formCard").hidden);

  $("#fcForm").onsubmit = async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));

    const { data: header, error } = await supabase.from("forecast_plans").insert([{
      forecast_no: fd.forecast_no,
      customer_id: fd.customer_id,
      forecast_month: fd.forecast_month,
      status: "SUBMITTED",
      prepared_by: state.user?.id || null,
      remarks: fd.remarks || null
    }]).select().single();

    if (error) {
      $("#formMsg").textContent = error.message;
      return;
    }

    const { error: lineErr } = await supabase.from("forecast_plan_lines").insert([{
      forecast_plan_id: header.id,
      product_id: fd.product_id,
      forecast_qty: Number(fd.forecast_qty || 0),
      confirmed_qty: Number(fd.confirmed_qty || 0),
      remarks: fd.remarks || null
    }]);

    if (lineErr) {
      $("#formMsg").textContent = lineErr.message;
      return;
    }

    $("#formCard").hidden = true;
    await forecast();
  };

  async function run() {
    const { data, error } = await supabase
      .from("forecast_plans")
      .select("*, customers(customer_name), forecast_plan_lines(forecast_qty, confirmed_qty, products(product_code, product_name))")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    const term = $("#search").value.toLowerCase();
    const filtered = (data || []).filter(r => (term ? JSON.stringify(r).toLowerCase().includes(term) : true));

    $("#list").innerHTML = table(filtered, [
      { label: "Forecast No", key: "forecast_no" },
      { label: "Customer", render: r => esc(r.customers?.customer_name || r.customer_id) },
      { label: "Month", key: "forecast_month" },
      { label: "Product", render: r => esc(r.forecast_plan_lines?.[0]?.products?.product_name || "-") },
      { label: "Forecast Qty", render: r => fmt(r.forecast_plan_lines?.[0]?.forecast_qty) },
      { label: "Confirmed Qty", render: r => fmt(r.forecast_plan_lines?.[0]?.confirmed_qty) },
      { label: "Status", key: "status" }
    ]);
  }

  $("#refresh").onclick = run;
  $("#search").oninput = run;
  await run();
       }
// =========================================================
// 5. CUSTOMER ORDERS (HEADER + LINE ITEM DATA ENTRY)
// =========================================================
async function orders() {
  const [custOpts, prodOpts, autoNo] = await Promise.all([
    fetchOptions("customers", c => `${c.customer_code} - ${c.customer_name}`, "customer_name"),
    fetchOptions("products", p => `${p.product_code} - ${p.product_name}`, "product_name"),
    nextNo("ORD", "ORD")
  ]);

  $("#content").innerHTML = shell("Customer Orders", "Sales orders and delivery commitments", `<button id="toggleForm" class="primary" style="width:auto">+ New Order</button>`) +
    `<div id="formCard" class="card" style="margin-top:16px" hidden>
      <h3>Create Customer Order</h3>
      <form id="ordForm" style="${formStyle()}">
        ${field("Order No *", `<input name="order_no" required value="${esc(autoNo)}" ${inp}>`)}
        ${field("Customer *", `<select name="customer_id" required ${inp}><option value="">-- Select Customer --</option>${custOpts}</select>`)}
        ${field("Customer PO No", `<input name="customer_po_no" ${inp}>`)}
        ${field("PO Date", `<input name="po_date" type="date" value="${today()}" ${inp}>`)}
        ${field("Required Delivery Date *", `<input name="required_delivery_date" type="date" required value="${today()}" ${inp}>`)}
        ${field("Product *", `<select name="product_id" required ${inp}><option value="">-- Select Product --</option>${prodOpts}</select>`)}
        ${field("Ordered Qty *", `<input name="ordered_qty" type="number" step="0.001" required ${inp}>`)}
        ${field("Remarks", `<input name="remarks" ${inp}>`)}
        <div style="grid-column:1/-1;display:flex;gap:10px;align-items:center">
          <button type="submit" class="primary" style="width:auto">Save Order</button>
          <span id="formMsg" class="msg"></span>
        </div>
      </form>
    </div>
    <div class="toolbar"><input id="search" placeholder="Search orders..."><button id="refresh" class="primary" style="width:auto">Refresh</button></div>
    <div id="list"></div>`;

  $("#toggleForm").onclick = () => ($("#formCard").hidden = !$("#formCard").hidden);

  $("#ordForm").onsubmit = async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));

    const { data: order, error } = await supabase.from("customer_orders").insert([{
      order_no: fd.order_no,
      customer_id: fd.customer_id,
      customer_po_no: fd.customer_po_no || null,
      po_date: fd.po_date || null,
      required_delivery_date: fd.required_delivery_date || null,
      status: "OPEN",
      created_by: state.user?.id || null,
      remarks: fd.remarks || null
    }]).select().single();

    if (error) {
      $("#formMsg").textContent = error.message;
      return;
    }

    const { error: lineErr } = await supabase.from("customer_order_lines").insert([{
      order_id: order.id,
      product_id: fd.product_id,
      ordered_qty: Number(fd.ordered_qty || 0)
    }]);

    if (lineErr) {
      $("#formMsg").textContent = lineErr.message;
      return;
    }

    $("#formCard").hidden = true;
    await orders();
  };

  async function run() {
    const { data, error } = await supabase
      .from("customer_orders")
      .select("*, customers(customer_name), customer_order_lines(ordered_qty, delivered_qty, balance_qty, products(product_name))")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    const term = $("#search").value.toLowerCase();
    const filtered = (data || []).filter(r => (term ? JSON.stringify(r).toLowerCase().includes(term) : true));

    $("#list").innerHTML = table(filtered, [
      { label: "Order No", key: "order_no" },
      { label: "Customer", render: r => esc(r.customers?.customer_name || r.customer_id) },
      { label: "PO No", key: "customer_po_no" },
      { label: "Product", render: r => esc(r.customer_order_lines?.[0]?.products?.product_name || "-") },
      { label: "Ordered", render: r => fmt(r.customer_order_lines?.[0]?.ordered_qty) },
      { label: "Balance", render: r => fmt(r.customer_order_lines?.[0]?.balance_qty) },
      { label: "Req. Date", key: "required_delivery_date" },
      { label: "Status", key: "status" }
    ]);
  }

  $("#refresh").onclick = run;
  $("#search").oninput = run;
  await run();
}
// =========================================================
// 6. PRODUCTION PLANS (HEADER + LINE ITEM DATA ENTRY)
// =========================================================
async function production() {
  const [prodOpts, custOpts, autoNo] = await Promise.all([
    fetchOptions("products", p => `${p.product_code} - ${p.product_name}`, "product_name"),
    fetchOptions("customers", c => `${c.customer_code} - ${c.customer_name}`, "customer_name"),
    nextNo("PP", "PP")
  ]);

  $("#content").innerHTML = shell("Production Plans", "Monthly / batch production planning", `<button id="toggleForm" class="primary" style="width:auto">+ New Production Plan</button>`) +
    `<div id="formCard" class="card" style="margin-top:16px" hidden>
      <h3>Create Production Plan</h3>
      <form id="ppForm" style="${formStyle()}">
        ${field("Plan No *", `<input name="plan_no" required value="${esc(autoNo)}" ${inp}>`)}
        ${field("Plan Month *", `<input name="plan_month" type="date" required value="${thisMonth()}" ${inp}>`)}
        ${field("Product *", `<select name="product_id" required ${inp}><option value="">-- Select Product --</option>${prodOpts}</select>`)}
        ${field("Customer (Optional)", `<select name="customer_id" ${inp}><option value="">-- Stock / General --</option>${custOpts}</select>`)}
        ${field("Required Qty *", `<input name="required_qty" type="number" step="0.001" required ${inp}>`)}
        ${field("Planned Qty *", `<input name="planned_qty" type="number" step="0.001" required ${inp}>`)}
        ${field("Remarks", `<input name="remarks" ${inp}>`)}
        <div style="grid-column:1/-1;display:flex;gap:10px;align-items:center">
          <button type="submit" class="primary" style="width:auto">Save Production Plan</button>
          <span id="formMsg" class="msg"></span>
        </div>
      </form>
    </div>
    <div class="toolbar"><input id="search" placeholder="Search plans..."><button id="refresh" class="primary" style="width:auto">Refresh</button></div>
    <div id="list"></div>`;

  $("#toggleForm").onclick = () => ($("#formCard").hidden = !$("#formCard").hidden);

  $("#ppForm").onsubmit = async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));

    const { data: plan, error } = await supabase.from("production_plans").insert([{
      plan_no: fd.plan_no,
      plan_month: fd.plan_month,
      status: "RELEASED",
      prepared_by: state.user?.id || null,
      remarks: fd.remarks || null
    }]).select().single();

    if (error) {
      $("#formMsg").textContent = error.message;
      return;
    }

    const { error: lineErr } = await supabase.from("production_plan_lines").insert([{
      production_plan_id: plan.id,
      product_id: fd.product_id,
      customer_id: fd.customer_id || null,
      required_qty: Number(fd.required_qty || 0),
      planned_qty: Number(fd.planned_qty || 0)
    }]);

    if (lineErr) {
      $("#formMsg").textContent = lineErr.message;
      return;
    }

    $("#formCard").hidden = true;
    await production();
  };

  async function run() {
    const { data, error } = await supabase
      .from("production_plans")
      .select("*, production_plan_lines(planned_qty, completed_qty, balance_qty, products(product_name))")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    const term = $("#search").value.toLowerCase();
    const filtered = (data || []).filter(r => (term ? JSON.stringify(r).toLowerCase().includes(term) : true));

    $("#list").innerHTML = table(filtered, [
      { label: "Plan No", key: "plan_no" },
      { label: "Month", key: "plan_month" },
      { label: "Product", render: r => esc(r.production_plan_lines?.[0]?.products?.product_name || "-") },
      { label: "Planned", render: r => fmt(r.production_plan_lines?.[0]?.planned_qty) },
      { label: "Completed", render: r => fmt(r.production_plan_lines?.[0]?.completed_qty) },
      { label: "Balance", render: r => fmt(r.production_plan_lines?.[0]?.balance_qty) },
      { label: "Status", key: "status" }
    ]);
  }

  $("#refresh").onclick = run;
  $("#search").oninput = run;
  await run();
}

// =========================================================
// 7. DAILY PRODUCTION PLANS (DATA ENTRY + LIST)
// =========================================================
async function daily() {
  const [prodOpts, shiftOpts, machOpts, autoNo] = await Promise.all([
    fetchOptions("products", p => `${p.product_code} - ${p.product_name}`, "product_name"),
    fetchOptions("shifts", s => `${s.shift_code} - ${s.shift_name}`, "shift_code"),
    fetchOptions("machines", m => `${m.machine_code} - ${m.machine_name}`, "machine_code"),
    nextNo("DPP", "DPP")
  ]);

  $("#content").innerHTML = shell("Daily Production Plans", "Shift & machine wise daily schedule", `<button id="toggleForm" class="primary" style="width:auto">+ New Daily Plan</button>`) +
    `<div id="formCard" class="card" style="margin-top:16px" hidden>
      <h3>Create Daily Production Plan</h3>
      <form id="dppForm" style="${formStyle()}">
        ${field("Daily Plan No *", `<input name="daily_plan_no" required value="${esc(autoNo)}" ${inp}>`)}
        ${field("Plan Date *", `<input name="plan_date" type="date" required value="${today()}" ${inp}>`)}
        ${field("Product *", `<select name="product_id" required ${inp}><option value="">-- Select Product --</option>${prodOpts}</select>`)}
        ${field("Shift", `<select name="shift_id" ${inp}><option value="">-- Select Shift --</option>${shiftOpts}</select>`)}
        ${field("Machine", `<select name="machine_id" ${inp}><option value="">-- Select Machine --</option>${machOpts}</select>`)}
        ${field("Planned Qty *", `<input name="planned_qty" type="number" step="0.001" required ${inp}>`)}
        <div style="grid-column:1/-1;display:flex;gap:10px;align-items:center">
          <button type="submit" class="primary" style="width:auto">Save Daily Plan</button>
          <span id="formMsg" class="msg"></span>
        </div>
      </form>
    </div>
    <div class="toolbar"><input id="search" placeholder="Search daily plans..."><button id="refresh" class="primary" style="width:auto">Refresh</button></div>
    <div id="list"></div>`;

  $("#toggleForm").onclick = () => ($("#formCard").hidden = !$("#formCard").hidden);

  $("#dppForm").onsubmit = async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));

    const { error } = await supabase.from("daily_production_plans").insert([{
      daily_plan_no: fd.daily_plan_no,
      plan_date: fd.plan_date,
      product_id: fd.product_id,
      shift_id: fd.shift_id || null,
      machine_id: fd.machine_id || null,
      planned_qty: Number(fd.planned_qty || 0),
      status: "RELEASED",
      prepared_by: state.user?.id || null
    }]);

    if (error) {
      $("#formMsg").textContent = error.message;
      return;
    }

    $("#formCard").hidden = true;
    await daily();
  };

  async function run() {
    const { data, error } = await supabase
      .from("daily_production_plans")
      .select("*, products(product_name), shifts(shift_name), machines(machine_name)")
      .order("plan_date", { ascending: false })
      .limit(100);

    if (error) throw error;

    const term = $("#search").value.toLowerCase();
    const filtered = (data || []).filter(r => (term ? JSON.stringify(r).toLowerCase().includes(term) : true));

    $("#list").innerHTML = table(filtered, [
      { label: "Daily Plan No", key: "daily_plan_no" },
      { label: "Date", key: "plan_date" },
      { label: "Product", render: r => esc(r.products?.product_name || "-") },
      { label: "Shift", render: r => esc(r.shifts?.shift_name || "-") },
      { label: "Machine", render: r => esc(r.machines?.machine_name || "-") },
      { label: "Planned Qty", render: r => fmt(r.planned_qty) },
      { label: "Status", key: "status" }
    ]);
  }

  $("#refresh").onclick = run;
  $("#search").oninput = run;
  await run();
}
// =========================================================
// 8. PRODUCTION ENTRY (DATA ENTRY + AUTO POST TO STOCK)
// =========================================================
async function entry() {
  const [prodOpts, shiftOpts, machOpts, dppOpts, autoNo] = await Promise.all([
    fetchOptions("products", p => `${p.product_code} - ${p.product_name}`, "product_name"),
    fetchOptions("shifts", s => `${s.shift_code} - ${s.shift_name}`, "shift_code"),
    fetchOptions("machines", m => `${m.machine_code} - ${m.machine_name}`, "machine_code"),
    fetchOptions("daily_production_plans", d => `${d.daily_plan_no} (${d.plan_date})`, "plan_date"),
    nextNo("PE", "PE")
  ]);

  $("#content").innerHTML = shell("Production Entries", "Record shift output and post good qty to stock", `<button id="toggleForm" class="primary" style="width:auto">+ New Production Entry</button>`) +
    `<div id="formCard" class="card" style="margin-top:16px" hidden>
      <h3>New Production Entry</h3>
      <form id="peForm" style="${formStyle()}">
        ${field("Entry No *", `<input name="production_entry_no" required value="${esc(autoNo)}" ${inp}>`)}
        ${field("Production Date *", `<input name="production_date" type="date" required value="${today()}" ${inp}>`)}
        ${field("Daily Plan (Optional)", `<select name="daily_plan_id" ${inp}><option value="">-- Direct Entry --</option>${dppOpts}</select>`)}
        ${field("Product *", `<select name="product_id" required ${inp}><option value="">-- Select Product --</option>${prodOpts}</select>`)}
        ${field("Shift", `<select name="shift_id" ${inp}><option value="">-- Select Shift --</option>${shiftOpts}</select>`)}
        ${field("Machine", `<select name="machine_id" ${inp}><option value="">-- Select Machine --</option>${machOpts}</select>`)}
        ${field("Produced Qty *", `<input name="produced_qty" type="number" step="0.001" required ${inp}>`)}
        ${field("Rejection Qty", `<input name="rejection_qty" type="number" step="0.001" value="0" ${inp}>`)}
        ${field("Rework Qty", `<input name="rework_qty" type="number" step="0.001" value="0" ${inp}>`)}
        ${field("Post Immediately?", `<select name="post_now" ${inp}><option value="YES">Yes - Post to Stock Now</option><option value="NO">No - Save as Draft</option></select>`)}
        ${field("Remarks", `<input name="remarks" ${inp}>`)}
        <div style="grid-column:1/-1;display:flex;gap:10px;align-items:center">
          <button type="submit" class="primary" style="width:auto">Save Production Entry</button>
          <span id="formMsg" class="msg"></span>
        </div>
      </form>
    </div>
    <div class="toolbar"><input id="search" placeholder="Search production entries..."><button id="refresh" class="primary" style="width:auto">Refresh</button></div>
    <div id="list"></div>`;

  $("#toggleForm").onclick = () => ($("#formCard").hidden = !$("#formCard").hidden);

  $("#peForm").onsubmit = async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));

    const { data: inserted, error } = await supabase.from("production_entries").insert([{
      production_entry_no: fd.production_entry_no,
      daily_plan_id: fd.daily_plan_id || null,
      production_date: fd.production_date,
      shift_id: fd.shift_id || null,
      machine_id: fd.machine_id || null,
      product_id: fd.product_id,
      produced_qty: Number(fd.produced_qty || 0),
      rejection_qty: Number(fd.rejection_qty || 0),
      rework_qty: Number(fd.rework_qty || 0),
      posting_status: "DRAFT",
      entered_by: state.user?.id || null,
      remarks: fd.remarks || null
    }]).select().single();

    if (error) {
      $("#formMsg").textContent = error.message;
      return;
    }

    if (fd.post_now === "YES" && inserted?.id) {
      const { error: postErr } = await supabase.rpc("post_production_entry", { p_entry_id: inserted.id });
      if (postErr) {
        $("#formMsg").textContent = "Saved as DRAFT, but posting failed: " + postErr.message;
        await run();
        return;
      }
    }

    $("#formCard").hidden = true;
    await entry();
  };

  window.postPE = async id => {
    const { error } = await supabase.rpc("post_production_entry", { p_entry_id: id });
    if (error) alert(error.message);
    else await run();
  };

  async function run() {
    const { data, error } = await supabase
      .from("production_entries")
      .select("*, products(product_name)")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    const term = $("#search").value.toLowerCase();
    const filtered = (data || []).filter(r => (term ? JSON.stringify(r).toLowerCase().includes(term) : true));

    $("#list").innerHTML = table(filtered, [
      { label: "Entry No", key: "production_entry_no" },
      { label: "Date", key: "production_date" },
      { label: "Product", render: r => esc(r.products?.product_name || "-") },
      { label: "Produced", render: r => fmt(r.produced_qty) },
      { label: "Rej", render: r => fmt(r.rejection_qty) },
      { label: "Good Qty", render: r => fmt(r.good_qty) },
      { label: "Status", key: "posting_status" },
      { label: "Action", render: r => r.posting_status === "DRAFT" ? `<button class="primary" style="padding:5px 10px;width:auto" onclick="postPE('${r.id}')">Post to Stock</button>` : `<span class="badge">Posted</span>` }
    ]);
  }

  $("#refresh").onclick = run;
  $("#search").oninput = run;
  await run();
}
// =========================================================
// 9. LIVE STOCK (OPENING / RECEIPT / ADJUSTMENT ENTRY + BALANCES)
// =========================================================
async function stock() {
  const [prodOpts, whOpts, autoNo] = await Promise.all([
    fetchOptions("products", p => `${p.product_code} - ${p.product_name}`, "product_name"),
    fetchOptions("warehouses", w => `${w.warehouse_code} - ${w.warehouse_name}`, "warehouse_name"),
    nextNo("STK", "STK")
  ]);

  $("#content").innerHTML = shell("Live Stock & Transactions", "Real-time inventory balances and stock entry", `<button id="toggleForm" class="primary" style="width:auto">+ Post Stock Entry</button>`) +
    `<div id="formCard" class="card" style="margin-top:16px" hidden>
      <h3>Post Stock Transaction</h3>
      <form id="stkForm" style="${formStyle()}">
        ${field("Transaction No *", `<input name="transaction_no" required value="${esc(autoNo)}" ${inp}>`)}
        ${field("Product *", `<select name="product_id" required ${inp}><option value="">-- Select Product --</option>${prodOpts}</select>`)}
        ${field("Transaction Type *", `<select name="transaction_type" required ${inp}><option value="OPENING">OPENING STOCK</option><option value="RECEIPT">RECEIPT</option><option value="ADJUSTMENT_IN">ADJUSTMENT IN (+)</option><option value="ADJUSTMENT_OUT">ADJUSTMENT OUT (-)</option><option value="HOLD">HOLD</option><option value="RELEASE">RELEASE</option></select>`)}
        ${field("Quantity *", `<input name="quantity" type="number" step="0.001" required ${inp}>`)}
        ${field("Warehouse (Optional)", `<select name="warehouse_id" ${inp}><option value="">-- Default / None --</option>${whOpts}</select>`)}
        ${field("Remarks", `<input name="remarks" ${inp}>`)}
        <div style="grid-column:1/-1;display:flex;gap:10px;align-items:center">
          <button type="submit" class="primary" style="width:auto">Post Stock</button>
          <span id="formMsg" class="msg"></span>
        </div>
      </form>
    </div>
    <div class="toolbar"><input id="search" placeholder="Search stock..."><button id="refresh" class="primary" style="width:auto">Refresh</button></div>
    <div id="list"></div>`;

  $("#toggleForm").onclick = () => ($("#formCard").hidden = !$("#formCard").hidden);

  $("#stkForm").onsubmit = async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));

    const { error } = await supabase.rpc("post_stock_transaction", {
      p_transaction_no: fd.transaction_no,
      p_product_id: fd.product_id,
      p_transaction_type: fd.transaction_type,
      p_quantity: Number(fd.quantity || 0),
      p_warehouse_id: fd.warehouse_id || null,
      p_location_id: null,
      p_reference_table: "manual_entry",
      p_reference_id: null,
      p_remarks: fd.remarks || null
    });

    if (error) {
      $("#formMsg").textContent = error.message;
      return;
    }

    $("#formCard").hidden = true;
    await stock();
  };

  async function run() {
    const { data, error } = await supabase
      .from("stock_balances")
      .select("*, products(product_code, product_name, uom), warehouses(warehouse_name)")
      .limit(200);

    if (error) throw error;

    const term = $("#search").value.toLowerCase();
    const filtered = (data || []).filter(r => (term ? JSON.stringify(r).toLowerCase().includes(term) : true));

    $("#list").innerHTML = table(filtered, [
      { label: "Product Code", render: r => esc(r.products?.product_code || "-") },
      { label: "Product Name", render: r => esc(r.products?.product_name || r.product_id) },
      { label: "Warehouse", render: r => esc(r.warehouses?.warehouse_name || "Default") },
      { label: "Physical", render: r => fmt(r.physical_qty) },
      { label: "Reserved", render: r => fmt(r.reserved_qty) },
      { label: "Hold", render: r => fmt(r.hold_qty) },
      { label: "Available", render: r => fmt((Number(r.physical_qty || 0) - Number(r.reserved_qty || 0) - Number(r.hold_qty || 0))) }
    ]);
  }

  $("#refresh").onclick = run;
  $("#search").oninput = run;
  await run();
}
// =========================================================
// 10. DELIVERY PLANS (DATA ENTRY + LIST)
// =========================================================
async function delivery() {
  const [custOpts, autoNo] = await Promise.all([
    fetchOptions("customers", c => `${c.customer_code} - ${c.customer_name}`, "customer_name"),
    nextNo("DP", "DP")
  ]);

  $("#content").innerHTML = shell("Delivery Plans", "Customer delivery schedules", `<button id="toggleForm" class="primary" style="width:auto">+ New Delivery Plan</button>`) +
    `<div id="formCard" class="card" style="margin-top:16px" hidden>
      <h3>Create Delivery Plan</h3>
      <form id="dpForm" style="${formStyle()}">
        ${field("Delivery Plan No *", `<input name="delivery_plan_no" required value="${esc(autoNo)}" ${inp}>`)}
        ${field("Plan Date *", `<input name="plan_date" type="date" required value="${today()}" ${inp}>`)}
        ${field("Customer *", `<select name="customer_id" required ${inp}><option value="">-- Select Customer --</option>${custOpts}</select>`)}
        ${field("Remarks", `<input name="remarks" ${inp}>`)}
        <div style="grid-column:1/-1;display:flex;gap:10px;align-items:center">
          <button type="submit" class="primary" style="width:auto">Save Delivery Plan</button>
          <span id="formMsg" class="msg"></span>
        </div>
      </form>
    </div>
    <div class="toolbar"><input id="search" placeholder="Search delivery plans..."><button id="refresh" class="primary" style="width:auto">Refresh</button></div>
    <div id="list"></div>`;

  $("#toggleForm").onclick = () => ($("#formCard").hidden = !$("#formCard").hidden);

  $("#dpForm").onsubmit = async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));

    const { error } = await supabase.from("delivery_plans").insert([{
      delivery_plan_no: fd.delivery_plan_no,
      plan_date: fd.plan_date,
      customer_id: fd.customer_id,
      status: "RELEASED",
      prepared_by: state.user?.id || null,
      remarks: fd.remarks || null
    }]);

    if (error) {
      $("#formMsg").textContent = error.message;
      return;
    }

    $("#formCard").hidden = true;
    await delivery();
  };

  async function run() {
    const { data, error } = await supabase
      .from("delivery_plans")
      .select("*, customers(customer_name)")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    const term = $("#search").value.toLowerCase();
    const filtered = (data || []).filter(r => (term ? JSON.stringify(r).toLowerCase().includes(term) : true));

    $("#list").innerHTML = table(filtered, [
      { label: "Plan No", key: "delivery_plan_no" },
      { label: "Plan Date", key: "plan_date" },
      { label: "Customer", render: r => esc(r.customers?.customer_name || r.customer_id) },
      { label: "Status", key: "status" },
      { label: "Remarks", key: "remarks" }
    ]);
  }

  $("#refresh").onclick = run;
  $("#search").oninput = run;
  await run();
}

// =========================================================
// 11. DISPATCH (HEADER + LINE + POST TO DEDUCT STOCK)
// =========================================================
async function dispatch() {
  const [custOpts, prodOpts, autoNo] = await Promise.all([
    fetchOptions("customers", c => `${c.customer_code} - ${c.customer_name}`, "customer_name"),
    fetchOptions("products", p => `${p.product_code} - ${p.product_name}`, "product_name"),
    nextNo("DISP", "DISP")
  ]);

  $("#content").innerHTML = shell("Dispatch", "Create dispatch and deduct finished goods stock", `<button id="toggleForm" class="primary" style="width:auto">+ New Dispatch</button>`) +
    `<div id="formCard" class="card" style="margin-top:16px" hidden>
      <h3>Create Dispatch</h3>
      <form id="dispForm" style="${formStyle()}">
        ${field("Dispatch No *", `<input name="dispatch_no" required value="${esc(autoNo)}" ${inp}>`)}
        ${field("Dispatch Date *", `<input name="dispatch_date" type="date" required value="${today()}" ${inp}>`)}
        ${field("Customer *", `<select name="customer_id" required ${inp}><option value="">-- Select Customer --</option>${custOpts}</select>`)}
        ${field("Invoice No", `<input name="invoice_no" ${inp}>`)}
        ${field("DC No", `<input name="dc_no" ${inp}>`)}
        ${field("Destination", `<input name="destination" ${inp}>`)}
        ${field("Product *", `<select name="product_id" required ${inp}><option value="">-- Select Product --</option>${prodOpts}</select>`)}
        ${field("Dispatch Qty *", `<input name="dispatch_qty" type="number" step="0.001" required ${inp}>`)}
        ${field("Remarks", `<input name="remarks" ${inp}>`)}
        <div style="grid-column:1/-1;display:flex;gap:10px;align-items:center">
          <button type="submit" class="primary" style="width:auto">Save Dispatch</button>
          <span id="formMsg" class="msg"></span>
        </div>
      </form>
    </div>
    <div class="toolbar"><input id="search" placeholder="Search dispatches..."><button id="refresh" class="primary" style="width:auto">Refresh</button></div>
    <div id="list"></div>`;

  $("#toggleForm").onclick = () => ($("#formCard").hidden = !$("#formCard").hidden);

  $("#dispForm").onsubmit = async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));

    const { data: disp, error } = await supabase.from("dispatches").insert([{
      dispatch_no: fd.dispatch_no,
      dispatch_date: fd.dispatch_date,
      customer_id: fd.customer_id,
      invoice_no: fd.invoice_no || null,
      dc_no: fd.dc_no || null,
      destination: fd.destination || null,
      status: "APPROVED",
      prepared_by: state.user?.id || null,
      remarks: fd.remarks || null
    }]).select().single();

    if (error) {
      $("#formMsg").textContent = error.message;
      return;
    }

    const { error: lineErr } = await supabase.from("dispatch_lines").insert([{
      dispatch_id: disp.id,
      product_id: fd.product_id,
      dispatch_qty: Number(fd.dispatch_qty || 0)
    }]);

    if (lineErr) {
      $("#formMsg").textContent = lineErr.message;
      return;
    }

    $("#formCard").hidden = true;
    await dispatch();
  };

  window.postDisp = async id => {
    const { error } = await supabase.rpc("post_dispatch", { p_dispatch_id: id });
    if (error) alert(error.message);
    else await run();
  };

  async function run() {
    const { data, error } = await supabase
      .from("dispatches")
      .select("*, customers(customer_name), dispatch_lines(dispatch_qty, products(product_name))")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    const term = $("#search").value.toLowerCase();
    const filtered = (data || []).filter(r => (term ? JSON.stringify(r).toLowerCase().includes(term) : true));

    $("#list").innerHTML = table(filtered, [
      { label: "Dispatch No", key: "dispatch_no" },
      { label: "Date", key: "dispatch_date" },
      { label: "Customer", render: r => esc(r.customers?.customer_name || r.customer_id) },
      { label: "Product", render: r => esc(r.dispatch_lines?.[0]?.products?.product_name || "-") },
      { label: "Qty", render: r => fmt(r.dispatch_lines?.[0]?.dispatch_qty) },
      { label: "Invoice", key: "invoice_no" },
      { label: "Status", key: "status" },
      { label: "Action", render: r => r.status !== "DISPATCHED" && r.status !== "CANCELLED" ? `<button class="primary" style="padding:5px 10px;width:auto" onclick="postDisp('${r.id}')">Post Dispatch</button>` : `<span class="badge">Dispatched</span>` }
    ]);
  }

  $("#refresh").onclick = run;
  $("#search").oninput = run;
  await run();
}
// =========================================================
// 12. APPROVALS
// =========================================================
async function approvals() {
  $("#content").innerHTML = shell("Approvals", "Pending and completed workflow approvals") + `<div id="list"></div>`;

  window.actApproval = async (id, status) => {
    const { error } = await supabase.from("approval_transactions").update({
      status,
      approved_by: state.user?.id || null,
      approved_at: new Date().toISOString()
    }).eq("id", id);

    if (error) alert(error.message);
    else await approvals();
  };

  const { data, error } = await supabase
    .from("approval_transactions")
    .select("*")
    .order("requested_at", { ascending: false })
    .limit(100);

  if (error) throw error;

  $("#list").innerHTML = table(data || [], [
    { label: "Module", key: "module_name" },
    { label: "Action", key: "action" },
    { label: "Status", key: "status" },
    { label: "Remarks", key: "remarks" },
    {
      label: "Decision",
      render: r => r.status === "PENDING"
        ? `<button class="primary" style="padding:4px 8px;width:auto" onclick="actApproval('${r.id}','APPROVED')">Approve</button> <button style="padding:4px 8px" onclick="actApproval('${r.id}','REJECTED')">Reject</button>`
        : esc(r.status)
    }
  ]);
}
// =========================================================
// 13. REPORTS (LIVE DASHBOARD VIEWS)
// =========================================================
async function reports() {
  $("#content").innerHTML = shell("Operational Reports", "Live summaries from Supabase reporting views") +
    `<div class="toolbar">
      <button class="primary" style="width:auto" id="repStock">Stock Summary</button>
      <button class="primary" style="width:auto" id="repOrders">Order Status</button>
      <button class="primary" style="width:auto" id="repProd">Production Summary</button>
      <button class="primary" style="width:auto" id="repDel">Pending Deliveries</button>
    </div>
    <div id="repOut"></div>`;

  $("#repStock").onclick = async () => {
    const { data, error } = await supabase.from("v_stock_dashboard").select("*");
    if (error) throw error;
    $("#repOut").innerHTML = table(data || [], [
      { label: "Code", key: "product_code" },
      { label: "Product", key: "product_name" },
      { label: "UOM", key: "uom" },
      { label: "Physical", render: r => fmt(r.physical_qty) },
      { label: "Reserved", render: r => fmt(r.reserved_qty) },
      { label: "Hold", render: r => fmt(r.hold_qty) },
      { label: "Available", render: r => fmt(r.available_qty) }
    ]);
  };

  $("#repOrders").onclick = async () => {
    const { data, error } = await supabase.from("v_customer_order_dashboard").select("*");
    if (error) throw error;
    $("#repOut").innerHTML = table(data || [], [
      { label: "Order No", key: "order_no" },
      { label: "Customer", key: "customer_name" },
      { label: "Req Date", key: "required_delivery_date" },
      { label: "Ordered", render: r => fmt(r.ordered_qty) },
      { label: "Delivered", render: r => fmt(r.delivered_qty) },
      { label: "Balance", render: r => fmt(r.balance_qty) },
      { label: "Status", key: "calculated_status" }
    ]);
  };

  $("#repProd").onclick = async () => {
    const { data, error } = await supabase.from("v_production_dashboard").select("*");
    if (error) throw error;
    $("#repOut").innerHTML = table(data || [], [
      { label: "Date", key: "production_date" },
      { label: "Code", key: "product_code" },
      { label: "Product", key: "product_name" },
      { label: "Produced", render: r => fmt(r.produced_qty) },
      { label: "Rejected", render: r => fmt(r.rejection_qty) },
      { label: "Good Qty", render: r => fmt(r.good_qty) }
    ]);
  };

  $("#repDel").onclick = async () => {
    const { data, error } = await supabase.from("v_delivery_pending").select("*");
    if (error) throw error;
    $("#repOut").innerHTML = table(data || [], [
      { label: "Plan No", key: "delivery_plan_no" },
      { label: "Customer", key: "customer_name" },
      { label: "Product", key: "product_name" },
      { label: "Req Date", key: "required_date" },
      { label: "Pending Qty", render: r => fmt(r.pending_qty) },
      { label: "Status", key: "delivery_status" }
    ]);
  };

  $("#repStock").click();
}
// =========================================================
// 14. AUDIT LOGS (system_audit_log)
// =========================================================
async function audit() {
  $("#content").innerHTML = shell("System Audit Log", "Database change history") + `<div id="list"></div>`;
  const { data, error } = await supabase
    .from("system_audit_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) throw error;

  $("#list").innerHTML = table(data || [], [
    { label: "Module", key: "module_name" },
    { label: "Table", key: "table_name" },
    { label: "Action", key: "action" },
    { label: "User ID", key: "user_id" },
    { label: "Timestamp", key: "created_at" }
  ]);
}

// =========================================================
// 15. ADMIN (MASTER SETUP: SHIFTS, MACHINES, WAREHOUSES, USERS)
// =========================================================
async function admin() {
  $("#content").innerHTML = shell("Administration & Masters", "Configure Shifts, Machines, Warehouses, and Users") +
    `<div class="grid">
      <div class="card">
        <h3>+ Add Shift</h3>
        <form id="shiftForm" style="display:grid;gap:8px">
          <input name="shift_code" required placeholder="Shift Code (e.g. S1)" ${inp}>
          <input name="shift_name" required placeholder="Shift Name (e.g. General Shift)" ${inp}>
          <button class="primary" type="submit">Save Shift</button>
        </form>
      </div>
      <div class="card">
        <h3>+ Add Machine</h3>
        <form id="machForm" style="display:grid;gap:8px">
          <input name="machine_code" required placeholder="Machine Code (e.g. MC-01)" ${inp}>
          <input name="machine_name" required placeholder="Machine Name (e.g. CNC-1)" ${inp}>
          <button class="primary" type="submit">Save Machine</button>
        </form>
      </div>
      <div class="card">
        <h3>+ Add Warehouse</h3>
        <form id="whForm" style="display:grid;gap:8px">
          <input name="warehouse_code" required placeholder="Warehouse Code (e.g. FG-WH)" ${inp}>
          <input name="warehouse_name" required placeholder="Warehouse Name (e.g. FG Store)" ${inp}>
          <button class="primary" type="submit">Save Warehouse</button>
        </form>
      </div>
    </div>
    <div id="list" style="margin-top:16px"></div>`;

  $("#shiftForm").onsubmit = async e => {
    e.preventDefault();
    const { error } = await supabase.from("shifts").insert([Object.fromEntries(new FormData(e.target))]);
    if (error) alert(error.message);
    else { alert("Shift saved!"); e.target.reset(); }
  };

  $("#machForm").onsubmit = async e => {
    e.preventDefault();
    const { error } = await supabase.from("machines").insert([Object.fromEntries(new FormData(e.target))]);
    if (error) alert(error.message);
    else { alert("Machine saved!"); e.target.reset(); }
  };

  $("#whForm").onsubmit = async e => {
    e.preventDefault();
    const { error } = await supabase.from("warehouses").insert([Object.fromEntries(new FormData(e.target))]);
    if (error) alert(error.message);
    else { alert("Warehouse saved!"); e.target.reset(); }
  };

  const { data } = await supabase.from("profiles").select("*").limit(100);
  $("#list").innerHTML = `<div class="card"><h3>Registered ERP Users</h3>` + table(data || [], [
    { label: "Employee Code", key: "employee_code" },
    { label: "Full Name", key: "full_name" },
    { label: "Email", key: "email" },
    { label: "Active", key: "is_active" }
  ]) + `</div>`;
}

init();
