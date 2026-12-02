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

async function init() {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) {
      await enter(session.user);
    } else {
      showLogin();
    }
  } catch (err) {
    console.error("Init error:", err);
    showLogin();
  }

  supabase.auth.onAuthStateChange(async (event, session) => {
    if (event === "SIGNED_IN" && session?.user) {
      await enter(session.user);
    } else if (event === "SIGNED_OUT") {
      showLogin();
    }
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

    // 1. Switch screens IMMEDIATELY so the app never gets stuck on login
    if ($("#loginView")) $("#loginView").hidden = true;
    if ($("#erpView")) $("#erpView").hidden = false;
    if ($("#userBadge")) $("#userBadge").textContent = user.email || "User";
    if ($("#loginMsg")) $("#loginMsg").textContent = "";

    // 2. Load dashboard right away
    loadPage("dashboard");

    // 3. Fetch profile in the background without blocking UI
    supabase
      .from("profiles")
      .select("id,full_name,email,is_active")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data: profile, error }) => {
        if (error) console.warn("Profile fetch warning:", error.message);
        if (profile) {
          state.profile = profile;
          if ($("#userBadge")) $("#userBadge").textContent = profile.full_name || user.email || "User";
        }
      })
      .catch(err => console.warn("Profile query skipped:", err));

  } catch (err) {
    console.error("Enter error:", err);
    if ($("#loginMsg")) {
      $("#loginMsg").textContent = "Error entering app: " + (err.message || err);
    }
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

if ($("#menuBtn")) {
  $("#menuBtn").onclick = () => $("#sidebar")?.classList.toggle("open");
}

document.querySelectorAll("[data-page]").forEach(b => (b.onclick = () => loadPage(b.dataset.page)));

async function loadPage(page) {
  state.page = page;
  $("#sidebar")?.classList.remove("open");
  const pages = {
    dashboard,
    customers,
    products,
    forecast,
    orders,
    production,
    daily,
    entry,
    stock,
    delivery,
    dispatch,
    approvals,
    reports,
    audit,
    admin
  };

  if (!pages[page]) {
    $("#content").innerHTML = `<div class="card"><h2>Page Not Found</h2><p>No handler for "${esc(page)}"</p></div>`;
    return;
  }

  $("#content").innerHTML = '<div class="card">Loading...</div>';
  try {
    await pages[page]();
  } catch (e) {
    $("#content").innerHTML = `<div class="card"><h2>Error</h2><p>${esc(e.message)}</p></div>`;
  }
}

function shell(title, sub = "") {
  return `<div class="page-head"><div><h1>${title}</h1><p class="muted">${sub}</p></div></div>`;
}

function table(rows, cols) {
  if (!rows?.length) return '<div class="empty">No records found.</div>';
  return `<div class="table-wrap"><table class="table"><thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${cols.map(c => `<td>${c.render ? c.render(r) : esc(r[c.key])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

async function count(tableName) {
  try {
    const r = await supabase.from(tableName).select("*", { count: "exact", head: true });
    if (r.error) {
      console.warn(`Count error on ${tableName}:`, r.error.message);
      return 0;
    }
    return r.count || 0;
  } catch {
    return 0;
  }
}

async function dashboard() {
  $("#content").innerHTML = shell("Management Dashboard", "Live summary from Supabase") +
    `<div class="grid">
      <div class="card"><div class="small">Customers</div><div class="kpi" id="kpi-cust">...</div></div>
      <div class="card"><div class="small">Products</div><div class="kpi" id="kpi-prod">...</div></div>
      <div class="card"><div class="small">Customer Orders</div><div class="kpi" id="kpi-orders">...</div></div>
      <div class="card"><div class="small">Dispatches</div><div class="kpi" id="kpi-disp">...</div></div>
    </div>
    <div class="card"><h3>ERP Workflow</h3><p>Forecast → Customer Order → Production Plan → Daily Plan → Production Entry → Stock → Delivery → Dispatch → Reports</p></div>`;

  const [cust, prod, ordersCount, dispatchCount] = await Promise.all([
    count("customers"),
    count("products"),
    count("customer_orders"),
    count("dispatches")
  ]);

  if ($("#kpi-cust")) $("#kpi-cust").textContent = cust;
  if ($("#kpi-prod")) $("#kpi-prod").textContent = prod;
  if ($("#kpi-orders")) $("#kpi-orders").textContent = ordersCount;
  if ($("#kpi-disp")) $("#kpi-disp").textContent = dispatchCount;
}

async function simpleList(tableName, title, columns, sub) {
  $("#content").innerHTML = shell(title, sub) + `<div class="toolbar"><input id="search" placeholder="Search..."><button id="refresh" class="primary" style="width:auto">Refresh</button></div><div id="list"></div>`;
  async function run() {
    const { data, error } = await supabase.from(tableName).select("*").limit(100);
    if (error) throw error;
    const term = $("#search").value.toLowerCase();
    const filtered = (data || []).filter(r => (term ? JSON.stringify(r).toLowerCase().includes(term) : true));
    $("#list").innerHTML = table(filtered, columns);
  }
  $("#refresh").onclick = run;
  $("#search").oninput = run;
  await run();
}

async function customers() {
  return simpleList("customers", "Customer Master", [
    { label: "Code", key: "customer_code" },
    { label: "Name", key: "customer_name" },
    { label: "Contact", key: "contact_person" },
    { label: "Phone", key: "phone" },
    { label: "Email", key: "email" },
    { label: "Active", key: "is_active" }
  ], "Customer master data");
}

async function products() {
  return simpleList("products", "Product Master", [
    { label: "Code", key: "product_code" },
    { label: "Name", key: "product_name" },
    { label: "Type", key: "product_type" },
    { label: "UOM", key: "uom" },
    { label: "Active", key: "is_active" }
  ], "Products and finished goods");
}

async function forecast() {
  return simpleList("forecast_plans", "Forecast Plans", [
    { label: "Plan No", key: "plan_no" },
    { label: "Plan Date", key: "plan_date" },
    { label: "Period", key: "period_start" },
    { label: "Status", key: "status" }
  ], "Forecast planning");
}

async function orders() {
  return simpleList("customer_orders", "Customer Orders", [
    { label: "Order No", key: "order_no" },
    { label: "Order Date", key: "order_date" },
    { label: "Customer", key: "customer_id" },
    { label: "Required Date", key: "required_date" },
    { label: "Status", key: "status" }
  ], "Customer requirements and order status");
}

async function production() {
  return simpleList("production_plans", "Production Plans", [
    { label: "Plan No", key: "plan_no" },
    { label: "Plan Date", key: "plan_date" },
    { label: "Status", key: "status" }
  ], "Production planning");
}

async function daily() {
  return simpleList("daily_production_plans", "Daily Production Plans", [
    { label: "Plan No", key: "daily_plan_no" },
    { label: "Plan Date", key: "plan_date" },
    { label: "Status", key: "status" }
  ], "Daily production schedule");
}

async function entry() {
  return simpleList("production_entries", "Production Entries", [
    { label: "Entry No", key: "entry_no" },
    { label: "Production Date", key: "production_date" },
    { label: "Produced", key: "produced_qty" },
    { label: "Rejected", key: "rejection_qty" },
    { label: "Rework", key: "rework_qty" },
    { label: "Good Qty", key: "good_qty" },
    { label: "Posting", key: "posting_status" }
  ], "Production results");
}

async function stock() {
  return simpleList("stock_balances", "Live Stock", [
    { label: "Material", key: "material_id" },
    { label: "Warehouse", key: "warehouse_id" },
    { label: "Location", key: "location_id" },
    { label: "Physical", key: "physical_qty" },
    { label: "Reserved", key: "reserved_qty" },
    { label: "Hold", key: "hold_qty" },
    { label: "Available", key: "available_qty" }
], "Physical, reserved, hold and available stock");
}
async function delivery() {
return simpleList("delivery_plans", "Delivery Plans", [
{ label: "Plan No", key: "plan_no" },
{ label: "Plan Date", key: "plan_date" },
{ label: "Required Date", key: "required_date" },
{ label: "Status", key: "status" }
], "Delivery planning");
}
async function dispatch() {
return simpleList("dispatches", "Dispatch", [
{ label: "Dispatch No", key: "dispatch_no" },
{ label: "Dispatch Date", key: "dispatch_date" },
{ label: "Customer", key: "customer_id" },
{ label: "Status", key: "status" },
{ label: "Posted", key: "posted_at" }
], "Dispatch and stock posting");
}
async function approvals() {
return simpleList("approval_transactions", "Approvals", [
{ label: "Document Type", key: "document_type" },
{ label: "Document ID", key: "document_id" },
{ label: "Status", key: "status" },
{ label: "Remarks", key: "remarks" }
], "Pending and completed approvals");
}
async function reports() {
$("#content").innerHTML = shell("Reports", "ERP operational reports") + 'Select a report module to generate summaries.';
}
async function audit() {
return simpleList("audit_logs", "Audit Logs", [
{ label: "Action", key: "action" },
{ label: "Table", key: "table_name" },
{ label: "User", key: "user_id" },
{ label: "Timestamp", key: "created_at" }
], "System activity history");
}
async function admin() {
return simpleList("profiles", "User Administration", [
{ label: "Full Name", key: "full_name" },
{ label: "Email", key: "email" },
{ label: "Active", key: "is_active" }
], "Manage ERP users");
}
init();
