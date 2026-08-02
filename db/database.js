const mongoose = require('mongoose');

const MONGODB_URI = 'mongodb+srv://danischakma_db_user:mVcyF7N1cjnxC5EU@cluster0.aspjnix.mongodb.net/payment_gateway';

// ─── Schemas ────────────────────────────────────────────────────────────────

const orderSchema = new mongoose.Schema({
  order_id:        { type: String, unique: true, required: true },
  amount:          { type: Number, required: true },
  product_name:    { type: String, default: 'My Product' },
  customer_email:  { type: String, default: '' },
  payment_method:  { type: String, default: 'bkash' },
  submitted_trx_id: String,
  matched_trx_id:  String,
  status:          { type: String, default: 'pending' },
  sms_data:        String,
  callback_url:    String,
  created_at:      { type: Date, default: Date.now },
  updated_at:      { type: Date, default: Date.now }
});

const smsLogSchema = new mongoose.Schema({
  raw_message:      { type: String, required: true },
  extracted_trx_id: String,
  extracted_amount: Number,
  sender:           String,
  received_at:      { type: Date, default: Date.now }
});

const gatewayConfigSchema = new mongoose.Schema({
  key:        { type: String, unique: true, required: true },
  value:      { type: String, required: true },
  updated_at: { type: Date, default: Date.now }
});

const Order        = mongoose.model('Order',         orderSchema);
const SmsLog       = mongoose.model('SmsLog',        smsLogSchema);
const GatewayConfig = mongoose.model('GatewayConfig', gatewayConfigSchema);

// ─── Init ────────────────────────────────────────────────────────────────────

async function initDB() {
  await mongoose.connect(MONGODB_URI);
  // Seed default merchant numbers if not already set
  await GatewayConfig.updateOne(
    { key: 'bkash_number' },
    { $setOnInsert: { key: 'bkash_number', value: '01712-345678', updated_at: new Date() } },
    { upsert: true }
  );
  await GatewayConfig.updateOne(
    { key: 'nagad_number' },
    { $setOnInsert: { key: 'nagad_number', value: '01812-345678', updated_at: new Date() } },
    { upsert: true }
  );
  console.log('MongoDB connected and initialized');
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function generateOrderId() {
  const today = new Date();
  const dd = String(today.getDate()).padStart(2, '0');
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const yy = String(today.getFullYear()).slice(-2);
  const dateStr = `${dd}${mm}${yy}`;
  const count = await Order.countDocuments({ order_id: new RegExp(`^ORD-${dateStr}-`) });
  return `ORD-${dateStr}-${String(count + 1).padStart(4, '0')}`;
}

async function getConfig(key) {
  const doc = await GatewayConfig.findOne({ key });
  return doc ? doc.value : null;
}

async function setConfig(key, value) {
  await GatewayConfig.updateOne(
    { key },
    { $set: { value, updated_at: new Date() } },
    { upsert: true }
  );
}

module.exports = { Order, SmsLog, GatewayConfig, initDB, generateOrderId, getConfig, setConfig };
