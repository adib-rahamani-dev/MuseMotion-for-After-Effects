'use strict';

const { MuseMotionMcpServer } = require('./server');

const server = new MuseMotionMcpServer();
console.error(`[MuseMotion MCP] Connected to Bridge target ${server.bridgeUrl} (token ${server.token ? 'configured' : 'MISSING'})`);
server.startStdio();
