
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return response({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return response({ error: "Server configuration is incomplete" }, 500);
    }

    const authHeader = req.headers.get("Authorization");

    if (!authHeader) {
      return response({ error: "Unauthorized" }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });

    const {
      data: { user: caller },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !caller) {
      return response({ error: "Invalid login session" }, 401);
    }

    // Verify SUPER_ADMIN role
    const { data: adminRole, error: roleError } = await userClient
      .from("user_roles")
      .select("role_id, roles!inner(role_code)")
      .eq("user_id", caller.id)
      .eq("roles.role_code", "SUPER_ADMIN")
      .maybeSingle();

    if (roleError || !adminRole) {
      return response({ error: "Only SUPER_ADMIN can create users" }, 403);
    }

    const body = await req.json();

    const {
      employee_code,
      full_name,
      email,
      mobile,
      department_id,
      designation_id,
      password,
      role_code = "USER",
    } = body;

    if (!employee_code || !full_name || !email || !password) {
      return response({
        error: "Employee code, full name, email and password are required",
      }, 400);
    }

    if (String(password).length < 8) {
      return response({ error: "Password must contain at least 8 characters" }, 400);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    // Check duplicate employee code
    const { data: existingEmployee, error: employeeCheckError } =
      await adminClient
        .from("profiles")
        .select("id")
        .eq("employee_code", employee_code)
        .maybeSingle();

    if (employeeCheckError) throw employeeCheckError;

    if (existingEmployee) {
      return response({ error: "Employee code already exists" }, 409);
    }

    // Find requested active role
    const { data: role, error: roleLookupError } = await adminClient
      .from("roles")
      .select("id, role_code")
      .eq("role_code", role_code)
      .eq("is_active", true)
      .maybeSingle();

    if (roleLookupError) throw roleLookupError;

    if (!role) {
      return response({ error: "Selected role does not exist or is inactive" }, 400);
    }

    // Create Supabase Auth user
    const { data: authData, error: createError } =
      await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name,
          employee_code,
        },
      });

    if (createError) throw createError;

    const newUser = authData.user;

    if (!newUser) {
      throw new Error("User creation failed");
    }

    // Create employee profile
    const { error: profileError } = await adminClient
      .from("profiles")
      .insert({
        id: newUser.id,
        employee_code,
        full_name,
        email,
        mobile: mobile || null,
        department_id: department_id || null,
        designation_id: designation_id || null,
        is_active: true,
        must_change_password: true,
      });

    if (profileError) {
      await adminClient.auth.admin.deleteUser(newUser.id);
      throw profileError;
    }

    // Assign role
    const { error: assignmentError } = await adminClient
      .from("user_roles")
      .insert({
        user_id: newUser.id,
        role_id: role.id,
        assigned_by: caller.id,
      });

    if (assignmentError) {
      await adminClient.from("profiles").delete().eq("id", newUser.id);
      await adminClient.auth.admin.deleteUser(newUser.id);
      throw assignmentError;
    }

    return response({
      success: true,
      message: "User created successfully",
      user_id: newUser.id,
      employee_code,
      email,
      role: role.role_code,
    });

  } catch (error) {
    console.error("Admin create user error:", error);

    return response({
      error: error instanceof Error ? error.message : String(error),
    }, 500);
  }
});
