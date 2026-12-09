const express = require('express');
const connection = require('../connection');
const auth = require('../services/authendication');

const router = express.Router();
const routeColors = [
  '#0355d9', '#03b24c', '#dd0013', '#e36904', '#6530a3', '#b48503',
  '#a32665', '#75401f', '#006b65', '#6f173f', '#555f12', '#353c45',
];
const routes = routeColors.map((color, index) => ({ number: index + 1, color }));
const fiberColors = ['Blue', 'Green', 'Orange', 'Violet', 'Red', 'Brown', 'Black',
  'Clear', 'Half White', 'Yellow', 'Pink', 'White'];

let schemaReady;
function ensureSchema(db) {
  schemaReady ??= db.query(`CREATE TABLE IF NOT EXISTS fiber_route_signals (
    fiber_number SMALLINT UNSIGNED NOT NULL PRIMARY KEY,
    signal_details TEXT NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch((error) => {
    schemaReady = undefined;
    throw error;
  });
  return schemaReady;
}

router.use(auth.authendicateToken);
router.get('/:route', auth.requirePermission('FIBER_ROUTES'), async (req, res) => {
  const route = routes.find(item => String(item.number) === req.params.route);
  if (!route) return res.status(404).json({ message: 'Fiber route not found' });

  const firstFiber = (route.number - 1) * fiberColors.length + 1;
  const lastFiber = firstFiber + fiberColors.length - 1;
  const db = connection.promise();
  await ensureSchema(db);
  const [saved] = await db.query(
    'SELECT fiber_number, signal_details FROM fiber_route_signals WHERE fiber_number BETWEEN ? AND ?',
    [firstFiber, lastFiber]
  );
  const signals = new Map(saved.map(row => [row.fiber_number, row.signal_details]));
  const fibers = fiberColors.map((color, index) => ({
    number: firstFiber + index,
    color: color === 'Clear' && route.number > 1 ? 'Clear / Light Blue' : color,
    signalDetails: signals.get(firstFiber + index) ?? '',
  }));
  res.json({ routes, route, fibers });
});

router.patch('/:route/:fiber', auth.requireAdmin, async (req, res) => {
  const route = routes.find(item => String(item.number) === req.params.route);
  const fiber = Number(req.params.fiber);
  const firstFiber = route && (route.number - 1) * fiberColors.length + 1;
  if (!route || !Number.isInteger(fiber) || fiber < firstFiber || fiber >= firstFiber + fiberColors.length) {
    return res.status(404).json({ message: 'Fiber not found on this route' });
  }

  const { signalDetails } = req.body ?? {};
  if (typeof signalDetails !== 'string' || signalDetails.length > 4000) {
    return res.status(400).json({ message: 'Enter up to 4,000 characters for signal details' });
  }
  const db = connection.promise();
  await ensureSchema(db);
  await db.query(`INSERT INTO fiber_route_signals (fiber_number, signal_details) VALUES (?, ?)
    ON DUPLICATE KEY UPDATE signal_details = ?`, [fiber, signalDetails, signalDetails]);
  res.json({ signalDetails });
});

router.use((error, _req, res, _next) => {
  console.error('Fiber route request failed:', error.code || error.name);
  res.status(500).json({ message: 'Fiber route request failed. Please try again.' });
});

module.exports = router;
