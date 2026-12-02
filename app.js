
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

if (!window.ERP_CONFIG?.SUPABASE_URL || !window.ERP_CONFIG?.SUPABASE_ANON_KEY) {
  document.body.innerHTML = '<div style="padding:30px;font-family:Arial"><h2>Configuration required</h2><p>Copy config.example.js to config.js and enter your Supabase URL and anon key.</p></div>';
  throw new Error("Missing ERP_CONFIG");
}
const supabase = createClient(window.ERP_CONFIG.SUPABASE_URL, window.ERP_CONFIG.SUPABASE_ANON_KEY);

const state = { user:null, profile:null, page:"dashboard" };
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt = n => Number(n||0).toLocaleString(undefined,{maximumFractionDigits:3});

async function init(){
  const {data:{session}}=await supabase.auth.getSession();
  if(session) await enter(session.user); else showLogin();
  supabase.auth.onAuthStateChange(async (_event,session)=>{
    if(session) await enter(session.user); else showLogin();
  });
}
function showLogin(){$("#loginView").hidden=false;$("#erpView").hidden=true}
async function enter(user){
  state.user=user;
  const {data:profile}=await supabase.from("profiles").select("id,full_name,email,is_active").eq("id",user.id).maybeSingle();
  state.profile=profile;
  $("#loginView").hidden=true;$("#erpView").hidden=false;
  $("#userBadge").textContent=profile?.full_name || user.email;
  loadPage("dashboard");
}

$("#loginForm").addEventListener("submit", async e => {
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

        if (data.user) {
            $("#loginMsg").textContent = "Login successful. Loading ERP...";

            await enter(data.user);

            $("#loginMsg").textContent = "";
        }

    } catch (err) {
        $("#loginMsg").textContent = err.message || "Unable to load ERP.";
    }
});

$("#logoutBtn").onclick=()=>supabase.auth.signOut();
$("#menuBtn").onclick=()=>$("#sidebar").classList.toggle("open");
document.querySelectorAll("[data-page]").forEach(b=>b.onclick=()=>loadPage(b.dataset.page));

async function loadPage(page){
  state.page=page;$("#sidebar").classList.remove("open");
  const pages={dashboard,customers,products,forecast,orders,production,daily,entry,stock,delivery,dispatch,approvals,reports,audit,admin};
  $("#content").innerHTML='<div class="card">Loading...</div>';
  try{await pages[page]();}catch(e){$("#content").innerHTML=`<div class="card"><h2>Error</h2><p>${esc(e.message)}</p></div>`}
}
function shell(title,sub=""){return `<div class="page-head"><div><h1>${title}</h1><p class="muted">${sub}</p></div></div>`}
function table(rows,cols){
  if(!rows?.length)return '<div class="empty">No records found.</div>';
  return `<div class="table-wrap"><table class="table"><thead><tr>${cols.map(c=>`<th>${esc(c.label)}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${cols.map(c=>`<td>${c.render?c.render(r):esc(r[c.key])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
async function count(tableName){const r=await supabase.from(tableName).select("*",{count:"exact",head:true});return r.count||0}
async function dashboard(){
  $("#content").innerHTML=shell("Management Dashboard","Live summary from Supabase");
  const [cust,prod,orders,dispatch]=await Promise.all([count("customers"),count("products"),count("customer_orders"),count("dispatches")]);
  $("#content").innerHTML+=`<div class="grid">
    <div class="card"><div class="small">Customers</div><div class="kpi">${cust}</div></div>
    <div class="card"><div class="small">Products</div><div class="kpi">${prod}</div></div>
    <div class="card"><div class="small">Customer Orders</div><div class="kpi">${orders}</div></div>
    <div class="card"><div class="small">Dispatches</div><div class="kpi">${dispatch}</div></div>
  </div>
  <div class="card"><h3>ERP Workflow</h3><p>Forecast → Customer Order → Production Plan → Daily Plan → Production Entry → Stock → Delivery → Dispatch → Reports</p></div>`;
}
async function simpleList(tableName,title,columns,sub){
  $("#content").innerHTML=shell(title,sub)+`<div class="toolbar"><input id="search" placeholder="Search..."><button id="refresh" class="primary" style="width:auto">Refresh</button></div><div id="list"></div>`;
  async function run(){
    let q=supabase.from(tableName).select("*").limit(100);
    const {data,error}=await q;
    if(error)throw error;
    const term=$("#search").value.toLowerCase();
    const filtered=(data||[]).filter(r=>term?JSON.stringify(r).toLowerCase().includes(term):true);
    $("#list").innerHTML=table(filtered,columns);
  }
  $("#refresh").onclick=run;$("#search").oninput=run;await run();
}
async function customers(){return simpleList("customers","Customer Master",[
 {label:"Code",key:"customer_code"},{label:"Name",key:"customer_name"},{label:"Contact",key:"contact_person"},
 {label:"Phone",key:"phone"},{label:"Email",key:"email"},{label:"Active",key:"is_active"}
],"Customer master data")}
async function products(){return simpleList("products","Product Master",[
 {label:"Code",key:"product_code"},{label:"Name",key:"product_name"},{label:"Type",key:"product_type"},
 {label:"UOM",key:"uom"},{label:"Active",key:"is_active"}
],"Products and finished goods")}
async function forecast(){return simpleList("forecast_plans","Forecast Plans",[
 {label:"Plan No",key:"plan_no"},{label:"Plan Date",key:"plan_date"},{label:"Period",key:"period_start"},
 {label:"Status",key:"status"}
],"Forecast planning")}
async function orders(){return simpleList("customer_orders","Customer Orders",[
 {label:"Order No",key:"order_no"},{label:"Order Date",key:"order_date"},{label:"Customer",key:"customer_id"},
 {label:"Required Date",key:"required_date"},{label:"Status",key:"status"}
],"Customer requirements and order status")}
async function production(){return simpleList("production_plans","Production Plans",[
 {label:"Plan No",key:"plan_no"},{label:"Plan Date",key:"plan_date"},{label:"Status",key:"status"}
],"Production planning")}
async function daily(){return simpleList("daily_production_plans","Daily Production Plans",[
 {label:"Plan No",key:"daily_plan_no"},{label:"Plan Date",key:"plan_date"},{label:"Status",key:"status"}
],"Daily production schedule")}
async function entry(){return simpleList("production_entries","Production Entries",[
 {label:"Entry No",key:"entry_no"},{label:"Production Date",key:"production_date"},{label:"Produced",key:"produced_qty"},
 {label:"Rejected",key:"rejection_qty"},{label:"Rework",key:"rework_qty"},{label:"Good Qty",key:"good_qty"},
 {label:"Posting",key:"posting_status"}
],"Production results")}
async function stock(){return simpleList("stock_balances","Live Stock",[
 {label:"Material",key:"material_id"},{label:"Warehouse",key:"warehouse_id"},{label:"Location",key:"location_id"},
 {label:"Physical",key:"physical_qty"},{label:"Reserved",key:"reserved_qty"},{label:"Hold",key:"hold_qty"},
 {label:"Available",key:"available_qty"}
],"Physical, reserved, hold and available stock")}
async function delivery(){return simpleList("delivery_plans","Delivery Plans",[
 {label:"Plan No",key:"plan_no"},{label:"Plan Date",key:"plan_date"},{label:"Required Date",key:"required_date"},{label:"Status",key:"status"}
],"Delivery planning")}
async function dispatch(){return simpleList("dispatches","Dispatch",[
 {label:"Dispatch No",key:"dispatch_no"},{label:"Dispatch Date",key:"dispatch_date"},{label:"Customer",key:"customer_id"},
 {label:"Status",key:"status"},{label:"Posted",key:"posted_at"}
],"Dispatch and stock posting")}
async function approvals(){return simpleList("approval_transactions","Approvals",[
 {label:"Document Type",key:"document_type"},{label:"Document ID",key:"document_id"},{label:"Status",key:"status"},
 {label:"Remarks",key:"remarks"}
],"Pending and completed approvals")}
async function reports(){
  $("#content").innerHTML=shell("Reports","Management and operational reporting")+
  `<div class="grid"><div class="card"><h3>Order Dashboard</h3><p>Use the customer order module for current order records.</p></div>
  <div class="card"><h3>Production Dashboard</h3><p>Use production entry and planning records for output/rejection analysis.</p></div>
  <div class="card"><h3>Stock Dashboard</h3><p>Use live stock balances for physical/reserved/available quantities.</p></div>
  <div class="card"><h3>Delivery Pending</h3><p>Use delivery plans and dispatch status to monitor pending quantities.</p></div></div>`;
}
async function audit(){return simpleList("system_audit_log","Audit Trail",[
 {label:"Time",key:"created_at"},{label:"Table",key:"table_name"},{label:"Action",key:"action"},
 {label:"Record",key:"record_id"},{label:"User",key:"user_id"}
],"System activity and change history")}
async function admin(){
  const [profiles,roles,depts]=await Promise.all([
    supabase.from("profiles").select("id,full_name,email,is_active").limit(100),
    supabase.from("roles").select("id,role_code,role_name,is_active").limit(100),
    supabase.from("departments").select("id,department_code,department_name,is_active").limit(100)
  ]);
  if(profiles.error)throw profiles.error;
  $("#content").innerHTML=shell("Administration","Users, roles, departments and security")+
  `<div class="grid">
    <div class="card"><h3>Users</h3><div class="kpi">${profiles.data?.length||0}</div></div>
    <div class="card"><h3>Roles</h3><div class="kpi">${roles.data?.length||0}</div></div>
    <div class="card"><h3>Departments</h3><div class="kpi">${depts.data?.length||0}</div></div>
    <div class="card"><h3>Security</h3><p>Auth passwords are managed by Supabase Auth. RLS remains the database security boundary.</p></div>
  </div>
  <div class="section"><h2>User Profiles</h2>${table(profiles.data||[],[
    {label:"Name",key:"full_name"},{label:"Email",key:"email"},{label:"Active",key:"is_active"},{label:"User ID",key:"id"}
  ])}</div>
  <div class="section"><h2>Roles</h2>${table(roles.data||[],[
    {label:"Code",key:"role_code"},{label:"Name",key:"role_name"},{label:"Active",key:"is_active"}
  ])}</div>`;
}

async function init() {
    const { data, error } = await supabase.auth.getSession();

    if (error) {
        showLogin();
        $("#loginMsg").textContent = error.message;
        return;
    }

    if (data.session) {
        await enter(data.session.user);
    } else {
        showLogin();
    }

    supabase.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT" || !session) {
            showLogin();
        }
    });
}

