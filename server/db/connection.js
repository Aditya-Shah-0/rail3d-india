import mongoose from 'mongoose';

let isConnected = false;
let lastError = null;

export async function connectMongo() {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) {
    lastError = 'MONGODB_URI not configured in server/.env';
    return false;
  }
  if (isConnected && mongoose.connection.readyState === 1) {
    return true;
  }
  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 10000,
      maxPoolSize: 10,
    });
    isConnected = true;
    lastError = null;
    return true;
  } catch (err) {
    isConnected = false;
    lastError = err?.message || 'MongoDB connection failed';
    return false;
  }
}

export function getMongoStatus() {
  return {
    connected: mongoose.connection.readyState === 1,
    readyState: mongoose.connection.readyState,
    dbName: mongoose.connection.name || null,
    error: lastError,
  };
}

mongoose.connection.on('disconnected', () => {
  isConnected = false;
});
