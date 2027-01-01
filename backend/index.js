require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');

const containerRoutes = require('./routes/containers');
const adminRoutes = require('./routes/admin');
const githubRoutes = require('./routes/github');
const agentRoutes = require('./routes/agent');
const sandboxRoutes = require('./routes/sandbox');
const { initDiscordBot } = require('./discordBot');

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/quickshare';
const { initCronJobs } = require('./cron');

// Environment validation
const requiredEnvVars = ['MONGODB_URI'];
const missingEnvVars = requiredEnvVars.filter(v => !process.env[v]);
if (missingEnvVars.length > 0) {
  console.error('❌ Missing required environment variables:', missingEnvVars.join(', '));
  process.exit(1);
}

console.log('Environment:', process.env.NODE_ENV || 'development');

// Middleware
app.use(cors({
  origin: [
    'http://localhost:5173',
    'http://localhost:3000',
    'https://kabada.vercel.app',
    'https://kabada-mjhi.onrender.com',
    'https://kabada.amplify.app',
    'https://codedock.amplify.app'
  ],
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Container-Access', 'X-Super-Admin-Token', 'X-Workspace-Session']
}));
// Repository context and draft batches can exceed Express's 100 KB default.
app.use('/api/agent', express.json({ limit: '3mb' }));
app.use('/api/sandbox', express.json({ limit: '6mb' }));
app.use('/api/github/commit', express.json({ limit: '6mb' }));
app.use('/api/github/commit-batch', express.json({ limit: '10mb' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Socket.IO setup
const io = new Server(server, {
  cors: {
    origin: true,
    methods: ['GET', 'POST'],
    credentials: true
  }
});

// Socket.IO connection handling
io.on('connection', (socket) => {
  console.log('🔌 Client connected:', socket.id);

  const { authorize } = require('./lib/containerAccess');
  let timer;
  let generation = 0;
  socket.on('join-container', async (id, access) => {
    const request = ++generation;
    try {
      const session = await authorize(id, access);
      if (!session?.expiresAt || !socket.connected || generation !== request) return;
      if (socket.data.room) socket.leave(socket.data.room);
      clearTimeout(timer);
      const room = 'container-' + id;
      socket.data.room = room;
      socket.join(room);
      timer = setTimeout(() => socket.leave(room), Math.max(0, session.expiresAt - Date.now()));
      timer.unref();
    } catch {
      socket.emit('join-failed');
    }
  });

  socket.on('leave-container', () => {
    generation++;
    clearTimeout(timer);
    if (socket.data.room) socket.leave(socket.data.room);
  });

  socket.on('disconnect', () => clearTimeout(timer));
  socket.on('disconnect', () => {
    console.log('🔌 Client disconnected:', socket.id);
  });
});

// Make io accessible to routes
app.set('io', io);

// API Routes
const account = require('./routes/account');
app.use('/api', account.identify);
app.use('/api/account', account.router);
app.use(['/api/github', '/api/agent', '/api/sandbox'], account.signedIn);
app.use('/api/containers', containerRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/github', githubRoutes);
app.use('/api/agent', agentRoutes);
app.use('/api/sandbox', sandboxRoutes);

// Health check with database status
app.get('/api/health', (req, res) => {
  const dbState = mongoose.connection.readyState;
  const dbStatus = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting'
  };

  res.json({
    status: dbState === 1 ? 'ok' : 'degraded',
    database: dbStatus[dbState] || 'unknown',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// Serve uploaded files statically (optional, for direct access)

// MongoDB connection options
const mongooseOptions = {
  serverSelectionTimeoutMS: 30000,
  socketTimeoutMS: 45000,
  maxPoolSize: 10,
  retryWrites: true,
};

// Connect to MongoDB with retry logic
const MAX_RETRIES = 5;
const RETRY_DELAY = 5000;

async function connectWithRetry(retries = MAX_RETRIES) {
  try {
    await mongoose.connect(MONGODB_URI, mongooseOptions);
    console.log('✅ Connected to MongoDB');

    server.listen(PORT, () => {
      console.log(`🚀 Server running on http://localhost:${PORT}`);
      console.log('🔌 Socket.IO ready for real-time connections');
      initCronJobs();
      initDiscordBot();
    });
  } catch (error) {
    console.error(`❌ MongoDB connection error (${MAX_RETRIES - retries + 1}/${MAX_RETRIES}):`, error.message);

    if (retries > 1) {
      console.log(`⏳ Retrying in ${RETRY_DELAY / 1000} seconds...`);
      await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
      return connectWithRetry(retries - 1);
    } else {
      console.error('❌ Failed to connect to MongoDB after maximum retries');
      process.exit(1);
    }
  }
}

// Handle MongoDB connection events
mongoose.connection.on('error', (err) => {
  console.error('MongoDB connection error:', err.message);
});

mongoose.connection.on('disconnected', () => {
  console.warn('⚠️ MongoDB disconnected');
});

mongoose.connection.on('reconnected', () => {
  console.log('✅ MongoDB reconnected');
});

// Start the server
connectWithRetry();

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n🔄 Graceful shutdown initiated...');
  await mongoose.connection.close();
  console.log('MongoDB connection closed.');
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\n🔄 SIGTERM received, shutting down gracefully...');
  await mongoose.connection.close();
  console.log('MongoDB connection closed.');
  process.exit(0);
});

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});
