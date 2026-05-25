const express = require('express');
const router = express.Router();
const { generateQRCode, lowerLock, raiseLock, getLockStatus, simulateDeparture } = require('../models/lock');
const { getSpotById } = require('../models/parking');

router.get('/qrcode/:spotId', (req, res) => {
  const spot = getSpotById(req.params.spotId);
  if (!spot) {
    return res.status(404).json({ success: false, error: '车位不存在' });
  }
  
  const qrCode = generateQRCode(req.params.spotId);
  res.json({ success: true, qrCode, spotId: req.params.spotId });
});

router.post('/scan', (req, res) => {
  const { qrCode, userId, spotId } = req.body;
  if (!qrCode || !userId || !spotId) {
    return res.status(400).json({ success: false, error: '缺少必要参数' });
  }
  
  const result = lowerLock(spotId, qrCode, userId);
  res.json(result);
});

router.post('/raise', (req, res) => {
  const { spotId } = req.body;
  if (!spotId) {
    return res.status(400).json({ success: false, error: '缺少车位ID' });
  }
  
  const result = raiseLock(spotId);
  res.json(result);
});

router.post('/departure', (req, res) => {
  const { spotId } = req.body;
  if (!spotId) {
    return res.status(400).json({ success: false, error: '缺少车位ID' });
  }
  
  const result = simulateDeparture(spotId);
  res.json(result);
});

router.get('/status/:spotId', (req, res) => {
  const result = getLockStatus(req.params.spotId);
  res.json(result);
});

module.exports = router;
