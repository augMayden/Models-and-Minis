const router = require('express').Router();

router.use('/auth', require('./auth'));
router.use('/users', require('./users'));
router.use('/listings', require('./listings'));
router.use('/cart', require('./cart'));
router.use('/orders', require('./orders'));
router.use('/notifications', require('./notifications'));
router.use('/admin', require('./admin'));
router.use('/webhooks', require('./webhooks'));

module.exports = router;