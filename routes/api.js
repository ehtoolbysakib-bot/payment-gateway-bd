const express = require("express");
const router = express.Router();
const {
  Order,
  SmsLog,
  getConfig,
  setConfig,
  generateOrderId,
} = require("../db/database");

// ─── Admin token (change this to secure your admin panel) ────────────────────
const ADMIN_TOKEN = "Sakib@7890";

function checkAdmin(req, res) {
  const token = (req.headers["authorization"] || req.query.token || "").replace(
    "Bearer ",
    "",
  );
  if (!token || token !== ADMIN_TOKEN) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return false;
  }
  return true;
}

// ─── Initiate payment ────────────────────────────────────────────────────────
router.post("/initiate", async (req, res) => {
  const {
    amount,
    product_name,
    payment_method,
    customer_email,
    callback_url,
    return_url,
  } = req.body;
  if (!amount)
    return res
      .status(400)
      .json({ success: false, message: "Amount is required" });
  if (isNaN(amount) || parseFloat(amount) <= 0)
    return res.status(400).json({ success: false, message: "Invalid amount" });

  try {
    const orderId = await generateOrderId();
    const method = payment_method === "nagad" ? "nagad" : "bkash";
    await Order.create({
      order_id: orderId,
      amount: parseFloat(amount),
      product_name: product_name || "My Product",
      customer_email: customer_email || "",
      payment_method: method,
      callback_url: callback_url || "",
      status: "pending",
    });
    const baseUrl = process.env.BASE_URL || `http://localhost:5000`;
    const paymentUrl = new URL(`${baseUrl}/`);
    paymentUrl.searchParams.set("order_id", orderId);
    paymentUrl.searchParams.set("product", product_name || "My Product");
    paymentUrl.searchParams.set("amount", amount);
    if (return_url) paymentUrl.searchParams.set("return_url", return_url);
    res.json({
      success: true,
      order_id: orderId,
      payment_url: paymentUrl.toString(),
    });
  } catch (err) {
    console.error("Initiate error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── Submit TRX ──────────────────────────────────────────────────────────────
router.post("/submit-trx", async (req, res) => {
  const { trx_id, amount, order_id } = req.body;
  if (!trx_id)
    return res.status(400).json({ success: false, message: "trx_id required" });

  const trxUpper = trx_id.trim().toUpperCase();
  const expectedAmount = amount ? parseFloat(amount) : null;

  try {
    if (order_id) {
      await Order.updateOne(
        { order_id },
        { $set: { submitted_trx_id: trxUpper, updated_at: new Date() } },
      );
    }

    const sms = await SmsLog.findOne({
      extracted_trx_id: new RegExp(`^${trxUpper}$`, "i"),
    }).sort({ received_at: -1 });

    if (sms) {
      const smsAmount = sms.extracted_amount ?? null;
      if (
        expectedAmount !== null &&
        smsAmount !== null &&
        Math.abs(smsAmount - expectedAmount) > 0.01
      ) {
        if (order_id) {
          await Order.updateOne(
            { order_id },
            {
              $set: {
                sms_data: sms.raw_message,
                status: "amount_mismatch",
                updated_at: new Date(),
              },
            },
          );
        }
        return res.json({
          success: false,
          status: "amount_mismatch",
          message: `পেমেন্টের পরিমাণ মিলছে না। প্রয়োজন ৳${expectedAmount}, SMS-এ পাওয়া গেছে ৳${smsAmount}`,
        });
      }

      if (order_id) {
        const order = await Order.findOne({ order_id });
        if (order) {
          await Order.updateOne(
            { order_id },
            {
              $set: {
                matched_trx_id: sms.extracted_trx_id,
                status: "completed",
                sms_data: sms.raw_message,
                updated_at: new Date(),
              },
            },
          );
          notifyCallback(order.callback_url, order_id, "completed");
        }
      }
      return res.json({
        success: true,
        status: "completed",
        extracted_amount: smsAmount,
      });
    }

    res.json({
      success: true,
      status: "pending",
      message: "Waiting for SMS confirmation",
    });
  } catch (err) {
    console.error("Submit TRX error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── Poll verification ───────────────────────────────────────────────────────
router.get("/poll-verification", async (req, res) => {
  const { trx_id, amount, order_id } = req.query;
  if (!trx_id && !order_id)
    return res.status(400).json({ success: false, message: "trx_id required" });

  try {
    if (order_id && !trx_id) {
      const order = await Order.findOne({ order_id });
      if (!order)
        return res
          .status(404)
          .json({ success: false, message: "Order not found" });
      if (order.status === "completed")
        return res.json({ success: true, status: "completed" });
      if (order.status === "amount_mismatch")
        return res.json({
          success: false,
          status: "amount_mismatch",
          message: `পেমেন্টের পরিমাণ মিলছে না। অর্ডার পরিমাণ: ৳${order.amount}`,
        });
      return res.json({ success: true, status: "pending" });
    }

    const trxUpper = trx_id.trim().toUpperCase();
    const expectedAmount = amount ? parseFloat(amount) : null;
    const sms = await SmsLog.findOne({
      extracted_trx_id: new RegExp(`^${trxUpper}$`, "i"),
    }).sort({ received_at: -1 });

    if (sms) {
      const smsAmount = sms.extracted_amount ?? null;
      if (
        expectedAmount !== null &&
        smsAmount !== null &&
        Math.abs(smsAmount - expectedAmount) > 0.01
      ) {
        return res.json({
          success: false,
          status: "amount_mismatch",
          message: `পেমেন্টের পরিমাণ মিলছে না। প্রয়োজন ৳${expectedAmount}, SMS-এ পাওয়া গেছে ৳${smsAmount}`,
        });
      }
      if (order_id) {
        const order = await Order.findOne({ order_id });
        if (order) {
          await Order.updateOne(
            { order_id },
            {
              $set: {
                matched_trx_id: sms.extracted_trx_id,
                status: "completed",
                sms_data: sms.raw_message,
                updated_at: new Date(),
              },
            },
          );
          notifyCallback(order.callback_url, order_id, "completed");
        }
      }
      return res.json({
        success: true,
        status: "completed",
        extracted_amount: smsAmount,
      });
    }

    res.json({ success: true, status: "pending" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── SMS Webhook ─────────────────────────────────────────────────────────────
router.post("/webhook/sms", async (req, res) => {
  const message =
    req.body.message || req.body.text || req.body.body || req.body.msg || "";
  const sender =
    req.body.sender ||
    req.body.from ||
    req.body.originator ||
    req.body.phone ||
    "";
  if (!message)
    return res
      .status(400)
      .json({ success: false, message: "message or text field required" });

  const trxKeywordMatch = message.match(/TrxID\s+([A-Z0-9]{6,12})/i);
  const trxAllMatches = message.match(/\b([A-Z0-9]{6,12})\b/g);
  const amountMatch = message.match(/Tk\.?\s*([\d,]+\.?\d*)/i);
  const extractedTrxId = trxKeywordMatch
    ? trxKeywordMatch[1].toUpperCase()
    : trxAllMatches
      ? trxAllMatches.find((t) => /[A-Z]/i.test(t) && /[0-9]/.test(t)) ||
        trxAllMatches.find((t) => /[A-Z]/i.test(t)) ||
        trxAllMatches.find((t) => t.length >= 6)
      : null;
  const extractedAmount = amountMatch
    ? parseFloat(amountMatch[1].replace(",", ""))
    : null;

  try {
    await SmsLog.create({
      raw_message: message,
      extracted_trx_id: extractedTrxId || null,
      extracted_amount: extractedAmount,
      sender: sender || "",
    });
    res.json({
      success: true,
      extracted_trx_id: extractedTrxId,
      extracted_amount: extractedAmount,
      trx_valid: !!extractedTrxId,
      amount_valid: extractedAmount !== null && extractedAmount > 0,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── Order status ────────────────────────────────────────────────────────────
router.get("/order-status", async (req, res) => {
  const { order_id } = req.query;
  if (!order_id)
    return res
      .status(400)
      .json({ success: false, message: "order_id required" });
  try {
    const order = await Order.findOne({ order_id }, "-_id -__v");
    if (!order)
      return res
        .status(404)
        .json({ success: false, message: "Order not found" });
    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── Config ──────────────────────────────────────────────────────────────────
router.get("/config", async (req, res) => {
  try {
    const bkash = (await getConfig("bkash_number")) || "01712-345678";
    const nagad = (await getConfig("nagad_number")) || "01812-345678";
    res.json({ success: true, bkash, nagad });
  } catch {
    res.json({ success: true, bkash: "01712-345678", nagad: "01812-345678" });
  }
});

// ─── Admin: update config ────────────────────────────────────────────────────
router.post("/admin/update-config", async (req, res) => {
  if (!checkAdmin(req, res)) return;
  const { bkash_number, nagad_number } = req.body;
  try {
    if (bkash_number) await setConfig("bkash_number", bkash_number);
    if (nagad_number) await setConfig("nagad_number", nagad_number);
    res.json({ success: true, message: "Config updated" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── Admin: orders ───────────────────────────────────────────────────────────
router.get("/admin/orders", async (req, res) => {
  if (!checkAdmin(req, res)) return;
  const { status, page = 1, limit = 20 } = req.query;
  try {
    const filter = status ? { status } : {};
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const [orders, total] = await Promise.all([
      Order.find(filter, "-_id -__v")
        .sort({ created_at: -1 })
        .skip(skip)
        .limit(parseInt(limit)),
      Order.countDocuments(filter),
    ]);
    res.json({
      success: true,
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      orders,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── Admin: SMS log ──────────────────────────────────────────────────────────
router.get("/admin/sms-log", async (req, res) => {
  if (!checkAdmin(req, res)) return;
  const { limit = 30 } = req.query;
  try {
    const logs = await SmsLog.find({}, "-_id -__v")
      .sort({ received_at: -1 })
      .limit(parseInt(limit));
    // Attach matched order_id where available
    const enriched = await Promise.all(
      logs.map(async (log) => {
        const obj = log.toObject();
        if (log.extracted_trx_id) {
          const matched = await Order.findOne(
            {
              matched_trx_id: new RegExp(`^${log.extracted_trx_id}$`, "i"),
              status: "completed",
            },
            "order_id",
          );
          obj.matched_order_id = matched ? matched.order_id : null;
        } else {
          obj.matched_order_id = null;
        }
        return obj;
      }),
    );
    res.json({ success: true, logs: enriched });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─── Callback helper ─────────────────────────────────────────────────────────
function notifyCallback(url, orderId, status) {
  if (!url) return;
  const https = require("https");
  const http = require("http");
  try {
    const data = JSON.stringify({ order_id: orderId, status });
    const parsed = new URL(url);
    const mod = parsed.protocol === "https:" ? https : http;
    const options = {
      hostname: parsed.hostname,
      path: parsed.pathname,
      port: parsed.port || (parsed.protocol === "https:" ? 443 : 80),
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(data),
      },
    };
    const req = mod.request(options);
    req.on("error", () => {});
    req.write(data);
    req.end();
  } catch {}
}

module.exports = router;
