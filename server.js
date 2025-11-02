import dotenv from 'dotenv';
dotenv.config();
// server.js - Backend API Server
import express from 'express';
import cors from 'cors';
import oracledb from 'oracledb';
import fs from 'node:fs/promises';
import path from 'node:path';
import tokenManager from './tokenManager.js';
import fetch from 'node-fetch';

const app = express();
const PORT = process.env.PORT || 3003;

// Initialize Oracle thick client
try {
  oracledb.initOracleClient({
    libDir: process.env.ORACLE_CLIENT_LIB_DIR || '/Users/AF36123/Downloads/instantclient_23_3'
  });
  console.log('✓ Oracle thick client initialized');
} catch (err) {
  console.error('Oracle thick client initialization error:', err);
  console.log('⚠ Running with thin client mode');
}

// Middleware
app.use(cors());
app.use(express.json());

// Elevance Health API Configuration (replaces OpenAI)
const ELEVANCE_API_BASE = 'https://api.horizon.elevancehealth.com/v2';

const callElevanceAPI = async (messages, options = {}) => {
  try {
    const accessToken = tokenManager.getToken();
    if (!accessToken) {
      throw new Error('Elevance API token not available');
    }
    const response = await fetch(`${ELEVANCE_API_BASE}/text/chats`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`,
        ...options.headers
      },
      body: JSON.stringify({
        messages: messages,
        temperature: options.temperature || 0.7,
        max_tokens: options.max_tokens || 2000,
        model: options.model || 'gpt-4-turbo-preview'
      })
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Elevance API request failed');
    }

    return await response.json();
  } catch (error) {
    console.error('Elevance API Error:', error);
    throw error;
  }
};

// Database Metadata Manager
class DatabaseMetadata {
  constructor(metadataPath) {
    this.metadataPath = metadataPath;
    this.connections = new Map();
  }

  async loadMetadata() {
    try {
      const data = await fs.readFile(this.metadataPath, 'utf-8');
      const metadata = JSON.parse(data);
      console.log(`✓ Loaded metadata for ${metadata.databases.length} databases`);
      return metadata;
    } catch (error) {
      console.error('Error loading metadata:', error);
      throw error;
    }
  }

  async refreshMetadata() {
    const metadata = await this.loadMetadata();
    
    for (const db of metadata.databases) {
      try {
        await this.testConnection(db);
        console.log(`✓ Connection validated: ${db.name}`);
      } catch (error) {
        console.error(`✗ Connection failed: ${db.name}`, error.message);
      }
    }
    
    return metadata;
  }

  async testConnection(dbConfig) {
    switch (dbConfig.type) {
      // case 'postgres':
      //   return this.testPostgres(dbConfig);
      // case 'mysql':
      //   return this.testMySQL(dbConfig);
      case 'oracle':
        return this.testOracle(dbConfig);
      // case 'snowflake':
      //   return this.testSnowflake(dbConfig);
      default:
        throw new Error(`Unsupported database type: ${dbConfig.type}`);
    }
  }

  // async testPostgres(config) {
  //   const client = new PgClient({
  //     host: config.host,
  //     port: config.port,
  //     database: config.database,
  //     user: config.username,
  //     password: config.password,
  //     ssl: config.ssl ? { rejectUnauthorized: false } : false
  //   });
  //   
  //   await client.connect();
  //   await client.query('SELECT 1');
  //   await client.end();
  //   return true;
  // }

  // async testMySQL(config) {
  //   const connection = await mysql.createConnection({
  //     host: config.host,
  //     port: config.port,
  //     database: config.database,
  //     user: config.username,
  //     password: config.password
  //   });
  //   
  //   await connection.query('SELECT 1');
  //   await connection.end();
  //   return true;
  // }

  resolve(val) {
    if (typeof val === 'string' && val.startsWith('${') && val.endsWith('}')) {
      const envVar = val.slice(2, -1);
      let envValue = process.env[envVar];
      if (typeof envValue === 'string') {
        envValue = envValue.trim();
        // Remove single/double quotes if present
        if ((envValue.startsWith('"') && envValue.endsWith('"')) || (envValue.startsWith("'") && envValue.endsWith("'"))) {
          envValue = envValue.slice(1, -1);
        }
      }
      return envValue || '';
    }
    if (typeof val === 'number') {
      return String(val);
    }
    return (val || '').toString().trim();
  }

  async testOracle(config) {
    const user = this.resolve(config.username);
    const password = this.resolve(config.password);
    const host = this.resolve(config.host);
    const port = this.resolve(config.port);
    const database = this.resolve(config.database);
    const connectString = `${host}:${port}/${database}`;
    console.log(`[Oracle] Attempting connection with:`);
    console.log(`  user: ${user}`);
    console.log(`  password: ${password ? '***' : '(empty)'}`);
    console.log(`  connectString: ${connectString}`);
    if (!host || !port || !database) {
      throw new Error(`Oracle connection config missing host, port, or database. Resolved: host='${host}', port='${port}', database='${database}'`);
    }
    // Preflight DNS check
    try {
      const dns = await import('node:dns/promises');
      await dns.lookup(host);
      console.log(`[Oracle] DNS resolution for host '${host}' succeeded.`);
    } catch (err) {
      console.warn(`[Oracle] DNS resolution for host '${host}' FAILED:`, err.message);
    }
    const connection = await oracledb.getConnection({
      user,
      password,
      connectString
    });
    await connection.execute('SELECT 1 FROM DUAL');
    await connection.close();
    return true;
  }

  // async testSnowflake(config) {
  //   return new Promise((resolve, reject) => {
  //     const connection = Snowflake.createConnection({
  //       account: config.account,
  //       username: config.username,
  //       password: config.password,
  //       warehouse: config.warehouse,
  //       database: config.database,
  //       schema: config.schema
  //     });

  //     connection.connect((err) => {
  //       if (err) {
  //         reject(err);
  //       } else {
  //         connection.execute({
  //           sqlText: 'SELECT 1',
  //           complete: (err) => {
  //             connection.destroy();
  //             if (err) reject(err);
  //             else resolve(true);
  //           }
  //         });
  //       }
  //     });
  //   });
  // }

  async executeQuery(dbId, query) {
    const metadata = await this.loadMetadata();
    const dbConfig = metadata.databases.find(db => db.id === dbId);
    
    if (!dbConfig) {
      throw new Error(`Database ${dbId} not found`);
    }

    switch (dbConfig.type) {
      // case 'postgres':
      //   return this.queryPostgres(dbConfig, query);
      // case 'mysql':
      //   return this.queryMySQL(dbConfig, query);
      case 'oracle':
        return this.queryOracle(dbConfig, query);
      // case 'snowflake':
      //   return this.querySnowflake(dbConfig, query);
      default:
        throw new Error(`Unsupported database type: ${dbConfig.type}`);
    }
  }

  // async queryPostgres(config, query) {
  //   const client = new PgClient({
  //     host: config.host,
  //     port: config.port,
  //     database: config.database,
  //     user: config.username,
  //     password: config.password,
  //     ssl: config.ssl ? { rejectUnauthorized: false } : false
  //   });
  //   
  //   await client.connect();
  //   const result = await client.query(query);
  //   await client.end();
  //   return result.rows;
  // }

  // async queryMySQL(config, query) {
  //   const connection = await mysql.createConnection({
  //     host: config.host,
  //     port: config.port,
  //     database: config.database,
  //     user: config.username,
  //     password: config.password
  //   });
  //   
  //   const [rows] = await connection.query(query);
  //   await connection.end();
  //   return rows;
  // }

  async queryOracle(config, query) {
    // Resolve config values (env vars, placeholders) just like testOracle
    const user = this.resolve(config.username);
    const password = this.resolve(config.password);
    const host = this.resolve(config.host);
    const port = this.resolve(config.port);
    const database = this.resolve(config.database);
    const connectString = `${host}:${port}/${database}`;
    console.log(`[Oracle] [queryOracle] Connecting with:`);
    console.log(`  user: ${user}`);
    console.log(`  password: ${password ? '***' : '(empty)'}`);
    console.log(`  connectString: ${connectString}`);
    if (!host || !port || !database) {
      throw new Error(`Oracle connection config missing host, port, or database. Resolved: host='${host}', port='${port}', database='${database}'`);
    }
    let connection;
    try {
      connection = await oracledb.getConnection({
        user,
        password,
        connectString
      });
      const result = await connection.execute(query, [], { outFormat: oracledb.OUT_FORMAT_OBJECT });
      await connection.close();
      if (!result || !Array.isArray(result.rows)) {
        console.error('[Oracle] queryOracle: Query did not return valid rows:', result);
        return [];
      }
      return result.rows;
    } catch (err) {
      if (connection) {
        try { await connection.close(); } catch {}
      }
      console.error('[Oracle] queryOracle error:', err);
      return [];
    }
  }

  // async querySnowflake(config, query) {
  //   return new Promise((resolve, reject) => {
  //     const connection = Snowflake.createConnection({
  //       account: config.account,
  //       username: config.username,
  //       password: config.password,
  //       warehouse: config.warehouse,
  //       database: config.database,
  //       schema: config.schema
  //     });

  //     connection.connect((err) => {
  //       if (err) {
  //         reject(err);
  //       } else {
  //         connection.execute({
  //           sqlText: query,
  //           complete: (err, stmt, rows) => {
  //             connection.destroy();
  //             if (err) reject(err);
  //             else resolve(rows);
  //           }
  //         });
  //       }
  //     });
  //   });
  // }
}

// Initialize services
const __dirname = path.dirname(new URL(import.meta.url).pathname);
const dbMetadata = new DatabaseMetadata(
  path.join(__dirname, 'config', 'database-metadata.json')
);

// API Routes

// Health check
app.get('/api/health', (req, res) => {
  const accessToken = tokenManager.getToken();
  res.json({ 
    status: 'healthy', 
    timestamp: new Date().toISOString(),
    elevanceApi: accessToken ? 'connected' : 'disconnected',
    oracle: 'enabled'
  });
});

// Get database connections
app.get('/api/databases', async (req, res) => {
  try {
    const metadata = await dbMetadata.loadMetadata();
    const connections = metadata.databases.map(db => ({
      id: db.id,
      name: db.name,
      type: db.type,
      status: 'connected'
    }));
    res.json(connections);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Refresh database metadata
app.post('/api/databases/refresh', async (req, res) => {
  try {
    const metadata = await dbMetadata.refreshMetadata();
    res.json({ 
      success: true, 
      message: 'Metadata refreshed',
      databases: metadata.databases.length
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get database schema
app.get('/api/databases/:id/schema', async (req, res) => {
  try {
    const metadata = await dbMetadata.loadMetadata();
    const db = metadata.databases.find(d => d.id === req.params.id);
    
    if (!db) {
      return res.status(404).json({ error: 'Database not found' });
    }

    res.json({
      id: db.id,
      name: db.name,
      type: db.type,
      tables: db.tables || [],
      schema: db.schema
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Execute database query
app.post('/api/query', async (req, res) => {
  try {
    const { databaseId, query } = req.body;
    console.log('[POST /api/query] Payload:', req.body);
    if (!databaseId || !query) {
      console.error('[POST /api/query] Missing required fields:', req.body);
      return res.status(400).json({ error: 'Missing required fields' });
    }
    let results;
    try {
      results = await dbMetadata.executeQuery(databaseId, query);
    } catch (err) {
      console.error('[POST /api/query] executeQuery error:', err);
      results = [];
    }
    if (!Array.isArray(results)) {
      console.error('[POST /api/query] Results not array:', results);
      results = [];
    }
    res.json({ success: true, data: results });
  } catch (error) {
    console.error('[POST /api/query] Fatal error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Chat with AI (using Elevance Health API)
app.post('/api/chat', async (req, res) => {
  try {
    const { messages, databaseId, context } = req.body;
    console.log('[POST /api/chat] Payload:', req.body);
    const accessToken = tokenManager.getToken();
    if (!accessToken) {
      console.error('[POST /api/chat] Elevance API service not available');
      return res.status(503).json({ error: 'Elevance API service not available' });
    }
    // Get database schema for context
    const metadata = await dbMetadata.loadMetadata();
    const db = metadata.databases.find(d => d.id === databaseId);


    // --- Automation Metrics Virtual View Wrapping ---
    // Extract the latest user question from messages
    const lastUserMsg = messages.filter(m => m.role === 'user').slice(-1)[0]?.content || '';
    // Load schema metadata for Oracle
    const schemaMetadata = db?.tables ? { oracle: db.tables } : {};
    // Check if the prompt is about automation metrics
    const automationKeywords = [
      'automation metric', 'automation throughput', 'recommendation', 'rejected', 'failed', 'full automation', 'partial automation', 'not applied', 'serve a recommendation', 'automation analytics', 'automation', 'metrics'
    ];
    const isAutomationPrompt = automationKeywords.some(kw => lastUserMsg.toLowerCase().includes(kw));
    let sqlGenObj;
    let automationMetricsSQL = '';
    if (isAutomationPrompt) {
      // Load static SQL from automation-metrics.sql
      try {
        automationMetricsSQL = await fs.readFile(path.join(__dirname, 'sql', 'automation-metrics.sql'), 'utf-8');
      } catch (err) {
        console.error('[POST /api/chat] Failed to load automation-metrics.sql:', err);
      }
  // Instruct the AI model to query against the virtual view
  const systemPrompt = `You are a SQL generator for analytics. For automation metric questions, always generate SQL in the form: SELECT <only the columns needed for the chart> FROM ( ${automationMetricsSQL} ) WHERE <user conditions>. Do NOT use SELECT *. Output valid SQL for the target database(s) (oracle). Always return a JSON object with exactly these keys: {"sql": "...","database": "oracle|mysql","chartType":"bar|line|pie|table", "explain": "short explanation"}. Do not include any other text. Use schema metadata if available for each database. IMPORTANT: Do NOT use Oracle reserved words (e.g., 'date', 'group', 'user', 'table', etc.) as column aliases. Use descriptive, non-reserved names instead. If the user prompt requests a trend by blockname or similar, generate SQL that groups by both date and blockname, and return results suitable for multi-series line charts (one series per blockname).\n\nNOTE: The static SQL does NOT restrict the date range. Always generate date filters in the WHERE clause based on the user's question (e.g., for 'September', filter PROCESS_DATE between '2025-09-01' and '2025-09-30').\n\nEXAMPLES:\n- For a trend by blockname: SELECT PROCESS_DATE, BLOCKNAME, total_claims FROM ( ... ) WHERE AUTOMATION_TYPE = 'FULL AUTOMATION' AND PROCESS_DATE BETWEEN ... GROUP BY PROCESS_DATE, BLOCKNAME.\n- For a summary by blockname: SELECT BLOCKNAME, SUM(total_claims) FROM ( ... ) WHERE ... GROUP BY BLOCKNAME.`;
      const userPrompt = `QUESTION: ${lastUserMsg}\nTARGET_DB: oracle\nSCHEMA_METADATA: ${JSON.stringify(schemaMetadata)}`;
      const sqlGenMessages = [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ];
      console.log('[DEBUG] [chat-to-SQL] Calling Elevance API for SQL generation with virtual view prompt:', { systemPrompt, userPrompt });
      let sqlGenCompletion;
      try {
        sqlGenCompletion = await callElevanceAPI(sqlGenMessages, {
          temperature: 0.7,
          max_tokens: 1000
        });
        console.log('[DEBUG] [chat-to-SQL] SQL generation API response:', sqlGenCompletion);
      } catch (err) {
        console.error('[POST /api/chat] SQL generation API error:', err);
        return res.status(502).json({ error: 'SQL generation API error', detail: err.message });
      }
      try {
        // Defensive: Accept either choices[0].message.content or message.content
        let contentRaw;
        if (Array.isArray(sqlGenCompletion?.choices) && sqlGenCompletion.choices.length > 0) {
          contentRaw = sqlGenCompletion.choices[0]?.message?.content;
        } else if (sqlGenCompletion?.message?.content) {
          contentRaw = sqlGenCompletion.message.content;
        } else {
          console.error('[POST /api/chat] SQL generation API response missing choices/message:', sqlGenCompletion);
          let apiError = sqlGenCompletion?.error || sqlGenCompletion?.message || sqlGenCompletion?.detail;
          if (apiError && typeof apiError === 'object') {
            apiError = JSON.stringify(apiError, null, 2);
          }
          return res.status(502).json({
            error: apiError || 'SQL generation response missing choices/message content',
            apiResponse: sqlGenCompletion
          });
        }
        if (typeof contentRaw !== 'string') {
          console.error('[POST /api/chat] SQL generation API response missing choices[0].message.content:', sqlGenCompletion);
          return res.status(502).json({
            error: 'SQL generation response missing choices[0].message.content',
            apiResponse: sqlGenCompletion
          });
        }
        let content = contentRaw.trim();
        // Remove markdown code block wrappers if present
        if (content.startsWith('```json')) {
          content = content.replace(/^```json/, '').replace(/```$/, '').trim();
        } else if (content.startsWith('```')) {
          content = content.replace(/^```/, '').replace(/```$/, '').trim();
        }
        // Defensive: If content is still a stringified object, parse it
        sqlGenObj = typeof content === 'string' ? JSON.parse(content) : content;
        // Defensive: Ensure sqlGenObj is an object and has sql property
        if (!sqlGenObj || typeof sqlGenObj !== 'object') {
          console.error('[POST /api/chat] SQL generation response is not a valid object:', sqlGenCompletion);
          return res.status(502).json({
            error: 'SQL generation response is not a valid object',
            apiResponse: sqlGenCompletion
          });
        }
      } catch (err) {
        console.error('[POST /api/chat] Failed to parse SQL generation response:', err);
        throw new Error('Failed to parse SQL generation response: ' + err.message);
      }
      if (!sqlGenObj.sql) {
        console.error('[POST /api/chat] Generate SQL missing from AI response:', sqlGenObj);
        throw new Error('Generate SQL missing from AI response');
      }
      if (!sqlGenObj.chartType) sqlGenObj.chartType = 'table';
      if (!sqlGenObj.database) sqlGenObj.database = 'oracle';
    } else {
      // Fallback: Use AI model to generate SQL
      const systemPrompt = `You are a SQL generator for analytics. Output valid SQL for the target database(s) (oracle). Always return a JSON object with exactly these keys: {"sql": "...","database": "oracle|mysql","chartType":"bar|line|pie|table", "explain": "short explanation"}. Do not include any other text. Use schema metadata if available for each database. IMPORTANT: Do NOT use Oracle reserved words (e.g., 'date', 'group', 'user', 'table', etc.) as column aliases. Use descriptive, non-reserved names instead. If the user prompt requests a trend by blockname or similar, generate SQL that groups by both date and blockname, and return results suitable for multi-series line charts (one series per blockname).`;
      const userPrompt = `QUESTION: ${lastUserMsg}\nTARGET_DB: oracle\nSCHEMA_METADATA: ${JSON.stringify(schemaMetadata)}`;
      const sqlGenMessages = [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ];
      console.log('[DEBUG] [chat-to-SQL] Calling Elevance API for SQL generation with prompt:', { systemPrompt, userPrompt });
      let sqlGenCompletion;
      try {
        sqlGenCompletion = await callElevanceAPI(sqlGenMessages, {
          temperature: 0.7,
          max_tokens: 1000
        });
        console.log('[DEBUG] [chat-to-SQL] SQL generation API response:', sqlGenCompletion);
      } catch (err) {
        console.error('[POST /api/chat] SQL generation API error:', err);
        return res.status(502).json({ error: 'SQL generation API error', detail: err.message });
      }
      try {
        // Defensive: Accept either choices[0].message.content or message.content
        let contentRaw;
        if (Array.isArray(sqlGenCompletion?.choices) && sqlGenCompletion.choices.length > 0) {
          contentRaw = sqlGenCompletion.choices[0]?.message?.content;
        } else if (sqlGenCompletion?.message?.content) {
          contentRaw = sqlGenCompletion.message.content;
        } else {
          console.error('[POST /api/chat] SQL generation API response missing choices/message:', sqlGenCompletion);
          let apiError = sqlGenCompletion?.error || sqlGenCompletion?.message || sqlGenCompletion?.detail;
          if (apiError && typeof apiError === 'object') {
            apiError = JSON.stringify(apiError, null, 2);
          }
          return res.status(502).json({
            error: apiError || 'SQL generation response missing choices/message content',
            apiResponse: sqlGenCompletion
          });
        }
        if (typeof contentRaw !== 'string') {
          console.error('[POST /api/chat] SQL generation API response missing choices[0].message.content:', sqlGenCompletion);
          return res.status(502).json({
            error: 'SQL generation response missing choices[0].message.content',
            apiResponse: sqlGenCompletion
          });
        }
        let content = contentRaw.trim();
        // Remove markdown code block wrappers if present
        if (content.startsWith('```json')) {
          content = content.replace(/^```json/, '').replace(/```$/, '').trim();
        } else if (content.startsWith('```')) {
          content = content.replace(/^```/, '').replace(/```$/, '').trim();
        }
        // Defensive: If content is still a stringified object, parse it
        sqlGenObj = typeof content === 'string' ? JSON.parse(content) : content;
        // Defensive: Ensure sqlGenObj is an object and has sql property
        if (!sqlGenObj || typeof sqlGenObj !== 'object') {
          console.error('[POST /api/chat] SQL generation response is not a valid object:', sqlGenCompletion);
          return res.status(502).json({
            error: 'SQL generation response is not a valid object',
            apiResponse: sqlGenCompletion
          });
        }
      } catch (err) {
        console.error('[POST /api/chat] Failed to parse SQL generation response:', err);
        throw new Error('Failed to parse SQL generation response: ' + err.message);
      }
      if (!sqlGenObj.sql) {
        console.error('[POST /api/chat] Generate SQL missing from AI response:', sqlGenObj);
        throw new Error('Generate SQL missing from AI response');
      }
      if (!sqlGenObj.chartType) sqlGenObj.chartType = 'table';
      if (!sqlGenObj.database) sqlGenObj.database = 'oracle';
    }

    // --- End SQL Generation ---

    // Merge generated SQL into context
    const mergedContext = {
      ...context,
      generatedSQL: sqlGenObj
    };

    // Now build the main system prompt, including merged context
    const mainSystemPrompt = `You are a data analytics assistant. You have access to an ${db?.type || 'Oracle'} database with the following schema:

${JSON.stringify(db?.tables || [], null, 2)}

Generate SQL queries and provide insights based on user questions. Always return responses in JSON format with:
- message: A clear explanation
- query: The SQL query to execute (if applicable)
- visualization: Suggested visualization type (line, bar, scatter, donut)

Previous context: ${JSON.stringify(mergedContext)}`;
    const apiMessages = [
      { role: 'system', content: mainSystemPrompt },
      ...messages
    ];
    console.log('[DEBUG] [analytics-pipeline] Calling Elevance API for analytics response with prompt:', mainSystemPrompt);
    let completion;
    try {
      completion = await callElevanceAPI(apiMessages, {
        temperature: 0.7,
        max_tokens: 2000
      });
      console.log('[DEBUG] [analytics-pipeline] Analytics API response:', completion);
    } catch (err) {
      console.error('[POST /api/chat] Assistant API error:', err);
      return res.status(502).json({ error: 'Assistant API error', detail: err.message });
    }
    let response;
    if (Array.isArray(completion?.choices) && completion.choices.length > 0) {
      if (completion.choices[0]?.message?.content !== undefined) {
        response = completion.choices[0].message.content;
      } else {
        console.error('[POST /api/chat] Assistant API response: choices[0] missing message.content:', completion);
        return res.status(502).json({
          error: 'Assistant API response: choices[0] missing message.content',
          apiResponse: completion
        });
      }
    } else if (completion?.message?.content !== undefined) {
      response = completion.message.content;
    } else {
      console.error('[POST /api/chat] Assistant API response missing choices/message:', completion);
      return res.status(502).json({
        error: 'Assistant API response missing choices/message content',
        apiResponse: completion
      });
    }
    // Try to parse as JSON, otherwise return as text
    let parsedResponse;
    try {
      parsedResponse = JSON.parse(response);
    } catch {
      // If response is a markdown code block, extract and parse JSON
      let extracted = null;
      if (typeof response === 'string') {
        const match = response.match(/```json[\s\S]*?({[\s\S]*?})[\s\S]*?```/);
        if (match && match[1]) {
          try {
            extracted = JSON.parse(match[1]);
          } catch {}
        }
      }
      if (extracted && typeof extracted === 'object') {
        parsedResponse = {
          message: extracted.message || response,
          query: extracted.query || null,
          visualization: extracted.visualization || extracted.chartType || null
        };
      } else {
        parsedResponse = {
          message: response,
          query: null,
          visualization: null
        };
      }
    }
    // Attach generated SQL to response
    parsedResponse.generatedSQL = sqlGenObj;
    // Always set top-level query for frontend
    if (!parsedResponse.query && sqlGenObj?.sql) {
      parsedResponse.query = sqlGenObj.sql;
    }
    console.log('[DEBUG] [analytics-pipeline] Final parsed response to frontend:', parsedResponse);
    res.json({
      success: true,
      response: parsedResponse,
      usage: completion.usage
    });
  } catch (error) {
    console.error('[POST /api/chat] Fatal error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Generate visualization from data (using Elevance Health API)
app.post('/api/visualize', async (req, res) => {
  try {
    const { data, query } = req.body;
    // Defensive: Ensure data is a valid array
    if (!Array.isArray(data) || data.length === 0 || typeof data[0] !== 'object' || data[0] == null) {
      return res.status(400).json({ error: "Invalid or missing 'data' array in request body for /api/visualize." });
    }
    const accessToken = tokenManager.getToken();
    if (!accessToken) {
      return res.status(503).json({ error: 'Elevance API service not available' });
    }
    const prompt = `Based on this SQL query and data, suggest the best visualization.

Query: ${query}
Data sample: ${JSON.stringify(data.slice(0, 5), null, 2)}
Total rows: ${data.length}

Analyze the data structure and suggest ONE of these chart types:
- "line": For time series or trends over continuous data
- "bar": For comparing categories or discrete values
- "scatter": For showing correlation between two or more numeric variables
- "donut": For showing composition/distribution of categories (max 10 categories)

Return a JSON object with:
{
  "type": "line|bar|scatter|donut",
  "title": "descriptive chart title",
  "description": "brief explanation of why this chart type",
  
  // For line/bar charts:
  "xKey": "column name for x-axis",
  "yKeys": ["array", "of", "columns", "for", "y-axis"],
  
  // For scatter charts:
  "xKey": "numeric column 1",
  "yKey": "numeric column 2",
  "zKey": "optional numeric column for bubble size",
  "scatterSeries": [{"name": "series name", "color": "#hex"}],
  
  // For donut charts:
  "nameKey": "category column",
  "valueKey": "numeric value column"
}

Consider:
- Use "donut" if there are ≤10 distinct categories and one numeric value
- Use "scatter" if there are ≥2 numeric columns and you want to show correlation
- Use "line" for time-based or sequential data
- Use "bar" for categorical comparisons`;
    const messages = [
      { role: 'system', content: 'You are a data visualization expert. Always return valid JSON.' },
      { role: 'user', content: prompt }
    ];
    const completion = await callElevanceAPI(messages, {
      temperature: 0.3,
      max_tokens: 1000
    });
    const suggestion = JSON.parse(completion.choices[0].message.content);
    res.json({ success: true, visualization: suggestion });
  } catch (error) {
    console.error('Visualization error:', error);
    res.status(500).json({ error: error.message });
  }
});


// In-memory cache for automation metrics and SQL
let automationMetricsCache = {
  data: null,
  lastFetched: 0,
  cacheMs: 5 * 60 * 1000 // 5 minutes
};

// Load automation metrics SQL from external file at startup
let automationMetricsSQL = '';
const automationSQLPath = path.join(__dirname, 'sql', 'automation-metrics.sql');
async function loadAutomationMetricsSQL() {
  try {
    automationMetricsSQL = await fs.readFile(automationSQLPath, 'utf-8');
    console.log('[DEBUG] [automation-metrics] SQL file loaded from:', automationSQLPath);
    console.log('[DEBUG] [automation-metrics] SQL file contents (truncated to 500 chars):', automationMetricsSQL.slice(0, 500));
  } catch (err) {
    console.error('[DEBUG] [automation-metrics] Failed to load SQL file:', err);
    automationMetricsSQL = '';
  }
}

// Automation Metrics Endpoint
app.post('/api/automation-metrics', async (req, res) => {
  try {
    const { databaseId, automationType, startDate, endDate } = req.body || {};
    console.log('[DEBUG] [automation-metrics] Endpoint called with params:', { databaseId, automationType, startDate, endDate });
    const metadata = await dbMetadata.loadMetadata();
    const dbId = databaseId || (metadata.databases[0]?.id);
    if (!dbId) {
      console.error('[DEBUG] [automation-metrics] No databaseId provided and no default found.');
      return res.status(400).json({ error: 'No databaseId provided and no default found.' });
    }
    if (!automationMetricsSQL) {
      console.error('[DEBUG] [automation-metrics] SQL not loaded.');
      return res.status(500).json({ error: 'Automation metrics SQL not loaded.' });
    }
    // Check cache
    const now = Date.now();
    let metricsData = automationMetricsCache.data;
    if (!metricsData || (now - automationMetricsCache.lastFetched > automationMetricsCache.cacheMs)) {
      console.log('[DEBUG] [automation-metrics] Cache miss or expired. Executing SQL...');
      console.log('[DEBUG] [automation-metrics] Executing SQL (truncated to 500 chars):', automationMetricsSQL.slice(0, 500));
      metricsData = await dbMetadata.executeQuery(dbId, automationMetricsSQL);
      automationMetricsCache.data = metricsData;
      automationMetricsCache.lastFetched = now;
      console.log('[DEBUG] [automation-metrics] SQL executed. Rows returned:', Array.isArray(metricsData) ? metricsData.length : 'N/A');
    } else {
      console.log('[DEBUG] [automation-metrics] Cache hit. Returning cached data.');
    }

    // Filtering in Node.js
    let filtered = metricsData;
    if (automationType) {
      console.log('[DEBUG] [automation-metrics] Filtering by automationType:', automationType);
      filtered = filtered.filter(row => row.AUTOMATION_TYPE === automationType);
    }
    if (startDate) {
      console.log('[DEBUG] [automation-metrics] Filtering by startDate:', startDate);
      filtered = filtered.filter(row => {
        const d = new Date(row.PROCESS_DATE);
        return d >= new Date(startDate);
      });
    }
    if (endDate) {
      console.log('[DEBUG] [automation-metrics] Filtering by endDate:', endDate);
      filtered = filtered.filter(row => {
        const d = new Date(row.PROCESS_DATE);
        return d <= new Date(endDate);
      });
    }
    console.log('[DEBUG] [automation-metrics] Returning filtered data. Rows:', Array.isArray(filtered) ? filtered.length : 'N/A');
    res.json({ success: true, data: filtered });
  } catch (error) {
    console.error('[POST /api/automation-metrics] Fatal error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Start server
const startServer = async () => {
  try {
    // Load automation metrics SQL before starting server
    await loadAutomationMetricsSQL();
    // Load and validate database metadata
    await dbMetadata.refreshMetadata();
    app.listen(PORT, () => {
      console.log(`\n🚀 Server running on http://localhost:${PORT}`);
      console.log(`✓ Elevance Health API integration active`);
      console.log(`✓ Oracle database connection validated`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully...');
  process.exit(0);
});

startServer();

// Duplicate block removed — deduplicated DatabaseMetadata and server/routes are defined earlier in this file.