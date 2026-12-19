'use strict';

const { TOOL_CATALOG } = require('./tool-catalog');
const {
  MCP_RESOURCES,
  MCP_RESOURCE_TEMPLATES,
  MCP_PROMPTS,
  getPromptMessages,
  sanitizeJsonSchemaForMcp,
  buildToolAnnotations
} = require('./mcp-definitions');
const { generateNonce, wrapUntrustedData } = require('./security');

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'];
const DEFAULT_MCP_PROTOCOL_VERSION = '2025-03-26';
const SERVER_INFO = {
  name: 'musemotion-after-effects',
  version: '2.0.0'
};

const IMAGE_RETURNING_TOOLS = new Set([
  'capture_current_frame',
  'capture_frame',
  'capture_frames',
  'render_frame_to_image',
  'get_layer_thumbnail',
  'capture_screen',
  'capture_window',
  'capture_region'
]);

class MuseMotionMcpCore {
  constructor(callBackendFn) {
    this.callBackend = callBackendFn;
  }

  getMcpTools() {
    const tools = Object.values(TOOL_CATALOG).map((t) => {
      const schema = sanitizeJsonSchemaForMcp(t.inputSchema);
      if (!schema.properties) schema.properties = {};
      schema.properties.idempotencyKey = {
        type: 'string',
        description: 'Optional idempotency key to prevent duplicate execution on retries.'
      };
      return {
        name: t.name,
        description: `[${t.executor.toUpperCase()} ${t.category} | ${t.accessLevel}] ${t.description}`,
        inputSchema: schema,
        annotations: buildToolAnnotations(t)
      };
    });

    tools.push(
      {
        name: 'get_bridge_status',
        description: '[Bridge] Check live After Effects CEP panel and Desktop Companion capabilities, access mode, pause/emergency state, and queue stats.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
      },
      {
        name: 'get_command_status',
        description: '[Bridge] Check status and result of a queued or approval-pending command by ID.',
        inputSchema: {
          type: 'object',
          required: ['commandId'],
          properties: {
            commandId: { type: 'string', description: 'Unique command ID (e.g. cmd_...).' }
          },
          additionalProperties: false
        },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
      },
      {
        name: 'get_pending_chat_messages',
        description: '[Chat] دریافت پیام‌های جدید کاربر از باکس چت داخل پنل افترافکت. Fetch pending user chat messages sent from the After Effects panel.',
        inputSchema: {
          type: 'object',
          properties: {
            limit: { type: 'number', minimum: 1, maximum: 100, description: 'Maximum messages to return (default 20).' },
            markProcessing: { type: 'boolean', description: 'Mark fetched pending messages as processing so another agent does not double-reply.' }
          },
          additionalProperties: false
        },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
      },
      {
        name: 'send_chat_reply',
        description: '[Chat] ارسال پاسخ زنده از طرف هوش مصنوعی به باکس چت و آواتار داخل پنل افترافکت. Reply to a panel user chat message in real time.',
        inputSchema: {
          type: 'object',
          required: ['replyToId', 'text'],
          properties: {
            replyToId: { type: 'string', minLength: 1, maxLength: 100, description: 'Chat message ID (e.g. chat_...).' },
            text: { type: 'string', minLength: 1, maxLength: 8000, description: 'Reply message text shown to the user inside the panel chat.' },
            status: { type: 'string', enum: ['replied', 'processing', 'failed'], description: 'Delivery status (default replied).' },
            error: { type: 'string', maxLength: 400, description: 'Optional safe error detail if status is failed.' },
            canUndo: { type: 'boolean', description: 'Show a one-click Undo button on this reply card when an AE edit was applied.' },
            toolSteps: {
              type: 'array',
              description: 'Optional list of live step pills shown inside the panel reply card.',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string', maxLength: 140 },
                  status: { type: 'string', enum: ['running', 'done', 'failed'] }
                }
              }
            },
            beforeImage: { type: 'string', description: 'Optional data:image/png;base64,... before-edit frame for comparison slider.' },
            afterImage: { type: 'string', description: 'Optional data:image/png;base64,... after-edit frame for comparison slider.' }
          },
          additionalProperties: false
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
      }
    );

    return tools;
  }

  async handleJsonRpc(msg) {
    if (Array.isArray(msg)) {
      const replies = [];
      for (const item of msg) {
        const r = await this.handleJsonRpc(item);
        if (r !== null) replies.push(r);
      }
      return replies.length > 0 ? replies : null;
    }

    if (!msg || msg.jsonrpc !== '2.0' || !msg.method) {
      return {
        jsonrpc: '2.0',
        id: msg && msg.id !== undefined ? msg.id : null,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' }
      };
    }

    const { id, method, params } = msg;

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return null;
    }

    if (method === 'initialize') {
      const reqVer = params && params.protocolVersion;
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(reqVer)
        ? reqVer
        : DEFAULT_MCP_PROTOCOL_VERSION;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false }
          },
          serverInfo: SERVER_INFO,
          instructions: 'MuseMotion exposes Adobe After Effects, Living Avatar UI, and guarded Desktop Companion tools. Start by reading musemotion://status or calling get_project_snapshot.'
        }
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: this.getMcpTools() }
      };
    }

    if (method === 'tools/call') {
      const toolName = params && params.name;
      const rawArgs = (params && params.arguments && typeof params.arguments === 'object') ? { ...params.arguments } : {};
      try {
        const result = await this.executeTool(toolName, rawArgs);
        return { jsonrpc: '2.0', id, result };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: JSON.stringify({ error: err.message }) }]
          }
        };
      }
    }

    if (method === 'resources/list') {
      return { jsonrpc: '2.0', id, result: { resources: MCP_RESOURCES } };
    }

    if (method === 'resources/templates/list') {
      return { jsonrpc: '2.0', id, result: { resourceTemplates: MCP_RESOURCE_TEMPLATES } };
    }

    if (method === 'resources/read') {
      const uri = params && params.uri;
      if (!uri || typeof uri !== 'string') {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Resource URI is required.' } };
      }
      try {
        const contents = await this.readResource(uri);
        return { jsonrpc: '2.0', id, result: { contents } };
      } catch (err) {
        return { jsonrpc: '2.0', id, error: { code: -32002, message: err.message } };
      }
    }

    if (method === 'prompts/list') {
      return { jsonrpc: '2.0', id, result: { prompts: MCP_PROMPTS } };
    }

    if (method === 'prompts/get') {
      const name = params && params.name;
      const messages = getPromptMessages(name, (params && params.arguments) || {});
      if (!messages) {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: `Prompt not found: ${name}` } };
      }
      const promptMeta = MCP_PROMPTS.find((p) => p.name === name);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          description: promptMeta ? promptMeta.description : '',
          messages
        }
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` }
    };
  }

  async readResource(uri) {
    if (uri === 'musemotion://status') {
      const res = await this.executeTool('get_bridge_status', {});
      return [{ uri, mimeType: 'application/json', text: res.content[0].text }];
    }
    if (uri === 'musemotion://project') {
      const res = await this.executeTool('get_project_info', {});
      return [{ uri, mimeType: 'application/json', text: res.content[0].text }];
    }
    if (uri === 'musemotion://compositions') {
      const res = await this.executeTool('list_compositions', {});
      return [{ uri, mimeType: 'application/json', text: res.content[0].text }];
    }
    if (uri === 'musemotion://assets') {
      const res = await this.executeTool('list_project_assets', {});
      return [{ uri, mimeType: 'application/json', text: res.content[0].text }];
    }
    if (uri === 'musemotion://fonts') {
      const res = await this.executeTool('list_fonts_used', {});
      return [{ uri, mimeType: 'application/json', text: res.content[0].text }];
    }
    if (uri === 'musemotion://effects') {
      const res = await this.executeTool('list_installed_effects', {});
      return [{ uri, mimeType: 'application/json', text: res.content[0].text }];
    }
    if (uri === 'musemotion://comp/active') {
      const res = await this.executeTool('get_composition_info', {});
      return [{ uri, mimeType: 'application/json', text: res.content[0].text }];
    }
    if (uri === 'musemotion://layers/selected') {
      const res = await this.executeTool('get_selected_layers', {});
      return [{ uri, mimeType: 'application/json', text: res.content[0].text }];
    }
    if (uri === 'musemotion://avatar') {
      const res = await this.executeTool('get_avatar_state', {});
      return [{ uri, mimeType: 'application/json', text: res.content[0].text }];
    }
    if (uri === 'musemotion://audit') {
      const resp = await this.callBackend('GET', '/api/commands?limit=15');
      return [{ uri, mimeType: 'application/json', text: JSON.stringify(resp.data, null, 2) }];
    }
    if (uri === 'musemotion://chat/inbox') {
      const resp = await this.callBackend('GET', '/api/chat/messages?status=pending&limit=20');
      return [{ uri, mimeType: 'application/json', text: JSON.stringify(resp.data, null, 2) }];
    }
    if (uri === 'musemotion://frame/current') {
      const res = await this.executeTool('capture_current_frame', {});
      const imgBlock = (res.content || []).find((c) => c.type === 'image');
      if (imgBlock) {
        return [{ uri, mimeType: imgBlock.mimeType || 'image/png', blob: imgBlock.data }];
      }
      return [{ uri, mimeType: 'application/json', text: res.content[0].text }];
    }
    const compLayersMatch = /^musemotion:\/\/comp\/(\d+)\/layers$/.exec(uri);
    if (compLayersMatch) {
      const res = await this.executeTool('list_layers', { compId: Number(compLayersMatch[1]) });
      return [{ uri, mimeType: 'application/json', text: res.content[0].text }];
    }
    const compMatch = /^musemotion:\/\/comp\/(\d+)$/.exec(uri);
    if (compMatch) {
      const res = await this.executeTool('get_composition_info', { compId: Number(compMatch[1]) });
      return [{ uri, mimeType: 'application/json', text: res.content[0].text }];
    }
    throw new Error(`Unknown MuseMotion resource URI: ${uri}`);
  }

  async executeTool(toolName, rawArgs) {
    if (toolName === 'get_bridge_status') {
      const resp = await this.callBackend('GET', '/api/status');
      return {
        isError: resp.statusCode >= 400,
        content: [{ type: 'text', text: JSON.stringify(resp.data, null, 2) }]
      };
    }

    if (toolName === 'get_command_status') {
      const cmdId = encodeURIComponent(String(rawArgs.commandId || ''));
      const resp = await this.callBackend('GET', `/api/commands?id=${cmdId}`);
      return {
        isError: resp.statusCode >= 400,
        content: [{ type: 'text', text: JSON.stringify(resp.data, null, 2) }]
      };
    }

    if (toolName === 'get_pending_chat_messages') {
      const limit = Number(rawArgs.limit || 20);
      const mark = rawArgs.markProcessing ? 'true' : 'false';
      const resp = await this.callBackend('GET', `/api/chat/messages?status=pending&limit=${encodeURIComponent(String(limit))}&markProcessing=${mark}`);
      const content = [];
      const msgs = (resp.data && Array.isArray(resp.data.messages)) ? resp.data.messages : [];
      const sanitizedMsgs = msgs.map((m) => {
        const atts = Array.isArray(m.attachments) ? m.attachments : [];
        return {
          ...m,
          attachments: atts.map((a) => ({ type: a.type, mimeType: a.mimeType, compName: a.compName, time: a.time, width: a.width, height: a.height }))
        };
      });
      content.push({
        type: 'text',
        text: JSON.stringify({ ...(resp.data || {}), messages: sanitizedMsgs }, null, 2)
      });
      for (const m of msgs) {
        if (!Array.isArray(m.attachments)) continue;
        for (const a of m.attachments) {
          if (a && a.base64 && a.mimeType) {
            content.push({ type: 'image', data: a.base64, mimeType: a.mimeType });
          }
        }
      }
      return {
        isError: resp.statusCode >= 400,
        content
      };
    }

    if (toolName === 'send_chat_reply') {
      const resp = await this.callBackend('POST', '/api/chat/reply', {
        replyToId: rawArgs.replyToId,
        text: rawArgs.text,
        status: rawArgs.status || 'replied',
        error: rawArgs.error || null,
        toolSteps: Array.isArray(rawArgs.toolSteps) ? rawArgs.toolSteps : null,
        beforeImage: rawArgs.beforeImage || null,
        afterImage: rawArgs.afterImage || null,
        canUndo: Boolean(rawArgs.canUndo)
      });
      return {
        isError: resp.statusCode >= 400,
        content: [{ type: 'text', text: JSON.stringify(resp.data, null, 2) }]
      };
    }

    if (!Object.prototype.hasOwnProperty.call(TOOL_CATALOG, toolName)) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Tool "${toolName}" is not allowlisted.` }]
      };
    }

    const idempotencyKey = rawArgs.idempotencyKey;
    delete rawArgs.idempotencyKey;

    const headers = {};
    if (idempotencyKey) {
      headers['Idempotency-Key'] = String(idempotencyKey);
    }

    const waitTimeout = toolName === 'start_render' || toolName === 'export_comp_as_video' ? 600000 : 35000;
    const resp = await this.callBackend(
      'POST',
      '/api/commands?wait=true',
      {
        tool: toolName,
        arguments: rawArgs,
        nonce: generateNonce(),
        source: 'mcp'
      },
      headers,
      waitTimeout
    );

    if (resp.statusCode >= 400) {
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify(resp.data, null, 2) }]
      };
    }

    const cmd = resp.data.command || resp.data;
    if (cmd && cmd.status === 'pending' && cmd.approvalState === 'pending') {
      return {
        isError: false,
        content: [{
          type: 'text',
          text: JSON.stringify({
            id: cmd.id,
            status: 'pending',
            approvalState: 'pending',
            payloadHash: cmd.payloadHash,
            expiresAt: cmd.expiresAt,
            message: 'This sensitive command requires manual approval in the After Effects MuseMotion panel. Ask the user to approve or reject it, then query get_command_status.',
            command: cmd
          }, null, 2)
        }]
      };
    }

    const resultObj = (cmd && cmd.result) ? cmd.result : cmd;
    const imageBlocks = [];

    if (IMAGE_RETURNING_TOOLS.has(toolName) && cmd && cmd.status === 'completed' && resultObj && resultObj.data) {
      const d = resultObj.data;
      if (d.imageBase64) {
        if (d.frameId) {
          try { await this.callBackend('GET', `/api/frames/${encodeURIComponent(d.frameId)}?format=json`); } catch (_e) {}
        }
        imageBlocks.push({
          type: 'image',
          data: d.imageBase64,
          mimeType: d.mimeType || 'image/png'
        });
        delete d.imageBase64;
      } else if (Array.isArray(d.frames)) {
        for (const fr of d.frames) {
          if (fr && fr.imageBase64) {
            if (fr.frameId) {
              try { await this.callBackend('GET', `/api/frames/${encodeURIComponent(fr.frameId)}?format=json`); } catch (_e) {}
            }
            imageBlocks.push({
              type: 'image',
              data: fr.imageBase64,
              mimeType: fr.mimeType || 'image/png'
            });
            delete fr.imageBase64;
          } else if (fr && fr.frameId) {
            const frameResp = await this.callBackend('GET', `/api/frames/${encodeURIComponent(fr.frameId)}?format=json`);
            if (frameResp.statusCode === 200 && frameResp.data && frameResp.data.base64) {
              imageBlocks.push({
                type: 'image',
                data: frameResp.data.base64,
                mimeType: frameResp.data.mimeType || 'image/png'
              });
            }
          }
        }
      } else if (d.frameId) {
        const frameResp = await this.callBackend('GET', `/api/frames/${encodeURIComponent(d.frameId)}?format=json`);
        if (frameResp.statusCode === 200 && frameResp.data && frameResp.data.base64) {
          imageBlocks.push({
            type: 'image',
            data: frameResp.data.base64,
            mimeType: frameResp.data.mimeType || 'image/png'
          });
        }
      }
    }

    const safeOutput = TOOL_CATALOG[toolName].category === 'read' || TOOL_CATALOG[toolName].category === 'audio'
      ? wrapUntrustedData(`musemotion:${toolName}`, resultObj)
      : resultObj;

    const content = [{ type: 'text', text: JSON.stringify(safeOutput, null, 2) }, ...imageBlocks];

    return {
      isError: Boolean(cmd && cmd.status === 'failed'),
      content
    };
  }
}

module.exports = {
  MuseMotionMcpCore,
  SUPPORTED_PROTOCOL_VERSIONS,
  DEFAULT_MCP_PROTOCOL_VERSION,
  SERVER_INFO
};
