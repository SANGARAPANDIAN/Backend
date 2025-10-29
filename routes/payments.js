const express = require('express');
const Razorpay = require('razorpay');
const rateLimit = require('express-rate-limit');
const router = express.Router();

// Load Razorpay configuration from environment variables
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID || 'rzp_live_R9eDcXzbFuPD4R',
  key_secret: process.env.RAZORPAY_KEY_SECRET || 'mbpchVkg8jNHwJuoxt3OfMat',
});

// Rate limiting for payment endpoints - 10 requests per minute per IP
const paymentRateLimit = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // Limit each IP to 10 requests per windowMs
  message: {
    success: false,
    error: 'Too many payment requests, please try again later.',
    code: 'PAYMENT_RATE_LIMIT'
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Apply rate limiting to all payment routes
router.use(paymentRateLimit);

// Input validation middleware
const validateOrderInput = (req, res, next) => {
  const { amount, receipt } = req.body;
  
  if (!amount || typeof amount !== 'number' || amount <= 0) {
    return res.status(400).json({
      success: false,
      error: 'Valid amount is required (must be a positive number)',
      code: 'INVALID_AMOUNT'
    });
  }
  
  if (amount > 50000) { // Maximum amount ₹50,000
    return res.status(400).json({
      success: false,
      error: 'Amount exceeds maximum limit of ₹50,000',
      code: 'AMOUNT_TOO_HIGH'
    });
  }
  
  if (!receipt || typeof receipt !== 'string' || receipt.trim().length === 0) {
    return res.status(400).json({
      success: false,
      error: 'Receipt is required',
      code: 'INVALID_RECEIPT'
    });
  }
  
  next();
};

/**
 * POST /create-razorpay-order
 * Creates a Razorpay order with auto-capture enabled
 */
router.post('/create-razorpay-order', validateOrderInput, async (req, res) => {
  try {
    const { amount, receipt, notes = {} } = req.body;
    
    console.log('🎯 Creating Razorpay order:', {
      amount,
      receipt,
      notes,
      timestamp: new Date().toISOString()
    });
    
    // Convert amount to paise (Razorpay expects amount in smallest currency unit)
    const amountInPaise = Math.round(amount * 100);
    
    // Create order with Razorpay API
    const orderOptions = {
      amount: amountInPaise,
      currency: 'INR',
      receipt: receipt,
      payment_capture: 1, // Enable auto-capture
      notes: {
        ...notes,
        created_at: new Date().toISOString(),
        app: 'RestaurantAppClean',
        auto_capture: 'enabled'
      }
    };
    
    console.log('📤 Sending to Razorpay:', orderOptions);
    
    const order = await razorpay.orders.create(orderOptions);
    
    console.log('✅ Razorpay order created successfully:', {
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      status: order.status,
      receipt: order.receipt
    });
    
    // Return the order details to frontend
    res.json({
      success: true,
      order: {
        id: order.id,
        amount: order.amount,
        currency: order.currency,
        receipt: order.receipt,
        status: order.status,
        created_at: order.created_at,
        notes: order.notes
      },
      message: 'Razorpay order created successfully with auto-capture enabled'
    });
    
  } catch (error) {
    console.error('❌ Error creating Razorpay order:', error);
    
    // Handle different Razorpay error types
    let errorMessage = 'Failed to create payment order';
    let statusCode = 500;
    let errorCode = 'ORDER_CREATION_FAILED';
    
    if (error.statusCode) {
      statusCode = error.statusCode;
      
      switch (error.statusCode) {
        case 400:
          errorMessage = 'Invalid payment details provided';
          errorCode = 'INVALID_REQUEST';
          break;
        case 401:
          errorMessage = 'Payment gateway authentication failed';
          errorCode = 'AUTH_FAILED';
          break;
        case 500:
          errorMessage = 'Payment gateway error. Please try again.';
          errorCode = 'GATEWAY_ERROR';
          break;
        default:
          errorMessage = error.description || error.message || errorMessage;
      }
    } else if (error.message) {
      errorMessage = error.message;
    }
    
    res.status(statusCode).json({
      success: false,
      error: errorMessage,
      code: errorCode,
      details: process.env.NODE_ENV !== 'production' ? error : undefined
    });
  }
});

/**
 * POST /verify-payment
 * Verifies a completed Razorpay payment (optional - for additional security)
 */
router.post('/verify-payment', async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    
    if (!razorpay_order_id || !razorpay_payment_id) {
      return res.status(400).json({
        success: false,
        error: 'Payment ID and Order ID are required',
        code: 'MISSING_PAYMENT_DETAILS'
      });
    }
    
    console.log('🔍 Verifying payment:', {
      order_id: razorpay_order_id,
      payment_id: razorpay_payment_id,
      has_signature: !!razorpay_signature
    });
    
    // Fetch payment details from Razorpay
    const payment = await razorpay.payments.fetch(razorpay_payment_id);
    
    console.log('📋 Payment details from Razorpay:', {
      id: payment.id,
      order_id: payment.order_id,
      status: payment.status,
      amount: payment.amount,
      currency: payment.currency,
      method: payment.method,
      captured: payment.captured
    });
    
    // Verify payment belongs to the order
    if (payment.order_id !== razorpay_order_id) {
      return res.status(400).json({
        success: false,
        error: 'Payment does not belong to the specified order',
        code: 'PAYMENT_ORDER_MISMATCH'
      });
    }
    
    // Check if payment is successful
    const isPaymentSuccessful = payment.status === 'captured' || payment.status === 'authorized';
    
    res.json({
      success: true,
      payment_verified: isPaymentSuccessful,
      payment_details: {
        id: payment.id,
        order_id: payment.order_id,
        status: payment.status,
        amount: payment.amount,
        currency: payment.currency,
        method: payment.method,
        captured: payment.captured,
        created_at: payment.created_at
      },
      message: isPaymentSuccessful ? 'Payment verified successfully' : 'Payment not completed'
    });
    
  } catch (error) {
    console.error('❌ Payment verification error:', error);
    
    let errorMessage = 'Payment verification failed';
    let statusCode = 500;
    
    if (error.statusCode === 400) {
      errorMessage = 'Invalid payment ID provided';
      statusCode = 400;
    } else if (error.statusCode === 404) {
      errorMessage = 'Payment not found';
      statusCode = 404;
    }
    
    res.status(statusCode).json({
      success: false,
      error: errorMessage,
      code: 'VERIFICATION_FAILED',
      details: process.env.NODE_ENV !== 'production' ? error : undefined
    });
  }
});

// Health check for payment service
router.get('/health', (req, res) => {
  res.json({
    success: true,
    service: 'Razorpay Payment Service',
    status: 'operational',
    timestamp: new Date().toISOString(),
    razorpay_configured: !!(process.env.RAZORPAY_KEY_ID || 'rzp_live_R9eDcXzbFuPD4R')
  });
});

module.exports = router;