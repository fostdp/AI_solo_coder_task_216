const express = require('express');
const router = express.Router();
const { getAllSpots, createReservation, getReservationById, cancelReservation, getSpotById } = require('../models/parking');

router.get('/spots', (req, res) => {
  const spots = getAllSpots();
  res.json({ success: true, spots });
});

router.get('/spots/:id', (req, res) => {
  const spot = getSpotById(req.params.id);
  if (!spot) {
    return res.status(404).json({ success: false, error: '车位不存在' });
  }
  res.json({ success: true, spot });
});

router.post('/reserve', (req, res) => {
  const { spotId, userId, duration } = req.body;
  if (!spotId || !userId) {
    return res.status(400).json({ success: false, error: '缺少必要参数' });
  }
  
  const reservation = createReservation(spotId, userId, duration || 60);
  if (!reservation) {
    return res.status(400).json({ success: false, error: '车位不可预约' });
  }
  
  res.json({ success: true, reservation });
});

router.get('/reservation/:id', (req, res) => {
  const reservation = getReservationById(req.params.id);
  if (!reservation) {
    return res.status(404).json({ success: false, error: '预约不存在' });
  }
  res.json({ success: true, reservation });
});

router.post('/reservation/:id/cancel', (req, res) => {
  const reservation = cancelReservation(req.params.id);
  if (!reservation) {
    return res.status(404).json({ success: false, error: '预约不存在' });
  }
  res.json({ success: true, reservation });
});

module.exports = router;
