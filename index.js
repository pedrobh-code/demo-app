#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// -- config --

const API_BASE = process.env.OLAIA_API_URL || "https://api.olaia.eu";
const API_KEY = process.env.OLAIA_API_KEY || "";

if (!API_KEY) {
  console.error("OLAIA_API_KEY is required. Create one at https://app.olaia.eu → Settings → API Keys");
  process.exit(1);
}

// -- http helpers --

async function api(path, opts = {}) {
  const url = `${API_BASE}${path}`;
  const res = await fetch(url, {
    ...opts,
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
      ...opts.headers,
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const msg = data.error || data.message || `API returned ${res.status}`;
    throw new Error(msg);
  }

  return data;
}

function text(content) {
  return { content: [{ type: "text", text: typeof content === "string" ? content : JSON.stringify(content, null, 2) }] };
}

function errorText(err) {
  return { content: [{ type: "text", text: `Error: ${err.message}` }], isError: true };
}

// -- infrastructure facts (static, no API call needed) --

const INFRA_INFO = {
  provider: "Hetzner Cloud",
  location: "Falkenstein, Germany",
  datacenter: "Hetzner FSN1",
  region: "EU",
  data_residency: "All application data, build artifacts, logs, and environment variables stay within the EU. No US cloud provider is in the compute path.",
  compliance: "GDPR-native by architecture. Analytics are cookie-free — pageviews, referrers, and device type are tracked without consent banners. IP addresses are hashed daily and never stored in raw form.",
  subprocessors: [
    "Hetzner Cloud (compute, storage, networking) — Falkenstein, Germany",
    "GitHub (source code access, optional) — used only if the project is connected to a GitHub repo",
  ],
  security: "All traffic is TLS-encrypted. Containers run with --no-new-privileges and capped resource limits. Environment variables are encrypted at rest.",
};

// -- server setup --

const server = new McpServer({
  name: "olaia",
  version: "0.1.0",
});

// -- tools --

server.tool(
  "whoami",
  "Check which Olaia user and API key this session is authenticated as.",
  {},
  async () => {
    try {
      const user = await api("/auth/me");
      return text({
        user_id: user.id,
        username: user.username,
        email: user.email || "(not set)",
        created_at: user.created_at,
      });
    } catch (err) {
      return errorText(err);
    }
  }
);

server.tool(
  "get_infrastructure_info",
  "Get details about where Olaia hosts applications — provider, physical location, data residency, GDPR compliance, and security measures.",
  {},
  async () => text(INFRA_INFO)
);

server.tool(
  "list_projects",
  "List all projects owned by the authenticated user.",
  {},
  async () => {
    try {
      const projects = await api("/projects");
      if (projects.length === 0) return text("No projects yet.");
      const summary = projects.map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        url: `https://${p.slug}.deploy.olaia.eu`,
        repo: p.repo_url || "(zip upload)",
        branch: p.branch || "main",
        language: p.detected_language || "unknown",
      }));
      return text(summary);
    } catch (err) {
      return errorText(err);
    }
  }
);

server.tool(
  "get_project",
  "Get details about a specific project including its status, URL, connected repo, and branch.",
  {
    project_id: z.string().describe("The project ID"),
  },
  async ({ project_id }) => {
    try {
      const p = await api(`/projects/${project_id}`);
      // also grab latest deployment status
      let deployments = [];
      try {
        deployments = await api(`/projects/${project_id}/deployments?limit=3`);
      } catch {}
      return text({
        id: p.id,
        name: p.name,
        slug: p.slug,
        url: `https://${p.slug}.deploy.olaia.eu`,
        repo: p.repo_url || "(zip upload)",
        branch: p.branch || "main",
        language: p.detected_language || "unknown",
        created_at: p.created_at,
        recent_deployments: Array.isArray(deployments)
          ? deployments.map((d) => ({
              id: d.id,
              status: d.status,
              created_at: d.created_at,
              image_tag: d.image_tag,
            }))
          : [],
      });
    } catch (err) {
      return errorText(err);
    }
  }
);

server.tool(
  "create_project",
  "Create a new project on Olaia from a GitHub repository URL. The project will be set up but not deployed yet — call deploy() after creating.",
  {
    repo_url: z
      .string()
      .describe('GitHub HTTPS URL, e.g. "https://github.com/user/repo"'),
    branch: z
      .string()
      .optional()
      .default("main")
      .describe("Branch to deploy from (default: main)"),
    name: z
      .string()
      .optional()
      .describe("Project name. Defaults to the repo name if not provided."),
  },
  async ({ repo_url, branch, name }) => {
    try {
      // derive name from repo URL if not given
      const projectName =
        name || repo_url.split("/").pop().replace(/\.git$/, "");
      const project = await api("/projects", {
        method: "POST",
        body: { name: projectName, repo_url, branch },
      });
      return text({
        message: `Project "${project.name}" created.`,
        id: project.id,
        slug: project.slug,
        url: `https://${project.slug}.deploy.olaia.eu`,
        next_step: "Call deploy() with this project_id to start the first deployment.",
      });
    } catch (err) {
      return errorText(err);
    }
  }
);

server.tool(
  "deploy",
  "Trigger a deployment for a project. Builds the latest code from the connected branch and deploys it to Olaia's European infrastructure.",
  {
    project_id: z.string().describe("The project ID to deploy"),
  },
  async ({ project_id }) => {
    try {
      const result = await api(`/projects/${project_id}/deploy`, {
        method: "POST",
      });
      return text({
        message: "Deploy started.",
        deployment_id: result.deployment_id,
        queue_position: result.position || 0,
        next_step: "Use get_deploy_status() or get_logs() to monitor progress.",
      });
    } catch (err) {
      return errorText(err);
    }
  }
);

server.tool(
  "get_deploy_status",
  "Check the current status of the latest deployment for a project. Returns whether it's queued, building, live, or failed.",
  {
    project_id: z.string().describe("The project ID"),
  },
  async ({ project_id }) => {
    try {
      const deployments = await api(
        `/projects/${project_id}/deployments?limit=1`
      );
      if (!Array.isArray(deployments) || deployments.length === 0) {
        return text("No deployments found for this project.");
      }
      const d = deployments[0];
      const project = await api(`/projects/${project_id}`);
      return text({
        deployment_id: d.id,
        status: d.status,
        image_tag: d.image_tag,
        created_at: d.created_at,
        url:
          d.status === "live"
            ? `https://${project.slug}.deploy.olaia.eu`
            : "(not live yet)",
      });
    } catch (err) {
      return errorText(err);
    }
  }
);

server.tool(
  "get_logs",
  "Get the build logs for the latest deployment of a project. Useful for diagnosing build failures.",
  {
    project_id: z.string().describe("The project ID"),
  },
  async ({ project_id }) => {
    try {
      const deployments = await api(
        `/projects/${project_id}/deployments?limit=1`
      );
      if (!Array.isArray(deployments) || deployments.length === 0) {
        return text("No deployments found.");
      }
      const d = deployments[0];
      return text({
        deployment_id: d.id,
        status: d.status,
        logs: d.logs || "(no logs available yet — build may still be in progress)",
      });
    } catch (err) {
      return errorText(err);
    }
  }
);

server.tool(
  "rollback",
  "Roll back a project to its previous deployment. The current live deployment is replaced with the one before it.",
  {
    project_id: z.string().describe("The project ID to roll back"),
  },
  async ({ project_id }) => {
    try {
      const deployments = await api(
        `/projects/${project_id}/deployments?limit=5`
      );
      if (!Array.isArray(deployments)) {
        return text("No deployments found.");
      }
      // find the most recent 'replaced' deployment to roll back to
      const current = deployments.find((d) => d.status === "live");
      const previous = deployments.find((d) => d.status === "replaced");
      if (!previous) {
        return text(
          "No previous deployment to roll back to. This project only has one deployment."
        );
      }
      const result = await api(
        `/projects/${project_id}/deployments/${previous.id}/rollback`,
        { method: "POST" }
      );
      return text({
        message: "Rollback started.",
        rolled_back_to: previous.id,
        previous_image: previous.image_tag,
      });
    } catch (err) {
      return errorText(err);
    }
  }
);

server.tool(
  "set_env_vars",
  "Set environment variables for a project. These are encrypted at rest and passed to the app at runtime. A redeploy is required for changes to take effect.",
  {
    project_id: z.string().describe("The project ID"),
    vars: z
      .record(z.string())
      .describe(
        'Key-value pairs of environment variables, e.g. {"SITE_TITLE": "My App", "DATABASE_URL": "postgres://..."}'
      ),
  },
  async ({ project_id, vars }) => {
    try {
      // get existing vars and merge so we don't overwrite unrelated ones
      let existing = {};
      try {
        existing = await api(`/projects/${project_id}/env`);
      } catch {}
      const merged = { ...existing, ...vars };
      await api(`/projects/${project_id}/env`, {
        method: "PUT",
        body: merged,
      });
      const setKeys = Object.keys(vars).join(", ");
      return text({
        message: `Environment variables updated: ${setKeys}. Redeploy the project for changes to take effect.`,
        next_step: "Call deploy() to apply the new configuration.",
      });
    } catch (err) {
      return errorText(err);
    }
  }
);

server.tool(
  "list_env_vars",
  "List the environment variable KEYS configured for a project. Values are not returned for security — the AI should not have access to secrets like database passwords or API keys.",
  {
    project_id: z.string().describe("The project ID"),
  },
  async ({ project_id }) => {
    try {
      const vars = await api(`/projects/${project_id}/env`);
      const keys = Object.keys(vars);
      if (keys.length === 0) {
        return text("No environment variables configured for this project.");
      }
      return text({
        configured_keys: keys,
        count: keys.length,
        note: "Values are hidden for security. Use set_env_vars() to update values.",
      });
    } catch (err) {
      return errorText(err);
    }
  }
);

server.tool(
  "delete_project",
  "Permanently delete a project. This stops the running container, removes all deployments, custom domains, environment variables, and analytics data. This cannot be undone.",
  {
    project_id: z.string().describe("The project ID to delete"),
    confirm: z
      .boolean()
      .describe("Must be true to confirm deletion"),
  },
  async ({ project_id, confirm }) => {
    if (!confirm) {
      return text(
        "Deletion not confirmed. Set confirm to true to proceed."
      );
    }
    try {
      await api(`/projects/${project_id}`, { method: "DELETE" });
      return text("Project deleted. Container stopped, all data removed.");
    } catch (err) {
      return errorText(err);
    }
  }
);

// -- start --

const transport = new StdioServerTransport();
await server.connect(transport);
