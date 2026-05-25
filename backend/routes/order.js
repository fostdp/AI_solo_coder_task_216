const express = require('express');
const router = express.Router();
const { getOrderById, getAllOrders } = require('../models/order');

router.get('/', (req, res) => {
  const orders = getAllOrders();
  res.json({ success: true, orders });
});

router.get('/:id', (req, res) => {
  const order = getOrderById(req.params.id);
  if (!order) {
    return res.status(404).json({ success: false, error: '订单不存在' });
  }
  res.json({ success: true, order });
});

module.exports = router;
