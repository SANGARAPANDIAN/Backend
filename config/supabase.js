// Supabase configuration for Node.js backend environment
const { createClient } = require('@supabase/supabase-js');

// Ensure Headers is available in Node.js environment
if (typeof Headers === 'undefined') {
  try {
    const fetch = require('node-fetch');
    global.Headers = fetch.Headers;
    global.Request = fetch.Request;
    global.Response = fetch.Response;
    global.fetch = fetch;
  } catch (error) {
    console.warn('node-fetch not available, using built-in fetch polyfill');
  }
}

// Supabase configuration
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
}

// Create Supabase client with Node.js optimized settings
const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false
  },
  realtime: {
    enabled: false
  },
  global: {
    headers: {
      'User-Agent': 'RestaurantAppClean-Backend/1.0.0 (Node.js)'
    }
  }
});

console.log('✅ Supabase client initialized for Node.js environment');

module.exports = { supabase };