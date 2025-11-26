const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const dotenv = require('dotenv');
const { Configuration, PlaidApi, PlaidEnvironments } = require('plaid');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Plaid Configuration
const configuration = new Configuration({
  basePath: PlaidEnvironments[process.env.PLAID_ENV || 'sandbox'],
  baseOptions: {
    headers: {
      'PLAID-CLIENT-ID': process.env.PLAID_CLIENT_ID,
      'PLAID-SECRET': process.env.PLAID_SECRET,
    },
  },
});

const plaidClient = new PlaidApi(configuration);

// Store access tokens (in production, use a database)
let accessTokens = {};
let itemIds = {};

// Analytics tracking
let analyticsData = {
  pageViews: 0,
  payPerUseClicks: 0,
  freemiumClicks: 0,
  userSessions: []
};

// Routes

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Server is running' });
});

// Create Plaid Link Token
app.post('/api/plaid/create_link_token', async (req, res) => {
  try {
    const { userId } = req.body;
    
    const request = {
      user: {
        client_user_id: userId || 'user-' + Date.now(),
      },
      client_name: 'WealthForecast Planner',
      products: ['transactions', 'auth'],
      country_codes: ['US'],
      language: 'en',
    };

    const response = await plaidClient.linkTokenCreate(request);
    res.json({ link_token: response.data.link_token });
  } catch (error) {
    console.error('Error creating link token:', error);
    res.status(500).json({ error: error.message });
  }
});

// Exchange Public Token
app.post('/api/plaid/exchange_public_token', async (req, res) => {
  try {
    const { public_token, userId } = req.body;
    
    const response = await plaidClient.itemPublicTokenExchange({
      public_token: public_token,
    });

    const accessToken = response.data.access_token;
    const itemId = response.data.item_id;

    accessTokens[userId] = accessToken;
    itemIds[userId] = itemId;

    res.json({ success: true });
  } catch (error) {
    console.error('Error exchanging token:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get Transactions
app.post('/api/plaid/transactions', async (req, res) => {
  try {
    const { userId, startDate, endDate } = req.body;
    const accessToken = accessTokens[userId];

    if (!accessToken) {
      // Return dummy data if no access token
      return res.json(getDummyTransactions());
    }

    const request = {
      access_token: accessToken,
      start_date: startDate || '2024-01-01',
      end_date: endDate || new Date().toISOString().split('T')[0],
    };

    const response = await plaidClient.transactionsGet(request);
    res.json({
      transactions: response.data.transactions,
      accounts: response.data.accounts,
    });
  } catch (error) {
    console.error('Error fetching transactions:', error);
    // Return dummy data on error
    res.json(getDummyTransactions());
  }
});

// Get Account Balance
app.post('/api/plaid/balance', async (req, res) => {
  try {
    const { userId } = req.body;
    const accessToken = accessTokens[userId];

    if (!accessToken) {
      return res.json(getDummyBalance());
    }

    const request = {
      access_token: accessToken,
    };

    const response = await plaidClient.accountsBalanceGet(request);
    res.json({ accounts: response.data.accounts });
  } catch (error) {
    console.error('Error fetching balance:', error);
    res.json(getDummyBalance());
  }
});

// Analytics Endpoints
app.post('/api/analytics/track', (req, res) => {
  const { eventType, userId, pricingModel, timestamp } = req.body;
  
  if (eventType === 'page_view') {
    analyticsData.pageViews++;
  } else if (eventType === 'pricing_click') {
    if (pricingModel === 'pay-per-use') {
      analyticsData.payPerUseClicks++;
    } else if (pricingModel === 'freemium') {
      analyticsData.freemiumClicks++;
    }
    
    analyticsData.userSessions.push({
      userId,
      pricingModel,
      timestamp: timestamp || new Date().toISOString()
    });
  }
  
  res.json({ success: true });
});

app.get('/api/analytics/results', (req, res) => {
  const totalClicks = analyticsData.payPerUseClicks + analyticsData.freemiumClicks;
  const payPerUseCTR = totalClicks > 0 ? (analyticsData.payPerUseClicks / analyticsData.pageViews) * 100 : 0;
  const freemiumCTR = totalClicks > 0 ? (analyticsData.freemiumClicks / analyticsData.pageViews) * 100 : 0;
  
  res.json({
    pageViews: analyticsData.pageViews,
    payPerUseClicks: analyticsData.payPerUseClicks,
    freemiumClicks: analyticsData.freemiumClicks,
    payPerUseCTR: payPerUseCTR.toFixed(2),
    freemiumCTR: freemiumCTR.toFixed(2),
    totalSessions: analyticsData.userSessions.length,
    userSessions: analyticsData.userSessions
  });
});

// Dummy Data Functions
function getDummyTransactions() {
  return {
    transactions: [
      { transaction_id: '1', date: '2024-01-15', name: 'Freelance Design', amount: -2200, category: ['Income', 'Freelance'] },
      { transaction_id: '2', date: '2024-01-20', name: 'Weekend Shift', amount: -900, category: ['Income', 'Part-time'] },
      { transaction_id: '3', date: '2024-01-25', name: 'Contract Payment', amount: -820, category: ['Income', 'Contract'] },
      { transaction_id: '4', date: '2024-01-05', name: 'Rent Payment', amount: 1050, category: ['Housing', 'Rent'] },
      { transaction_id: '5', date: '2024-01-10', name: 'Grocery Store', amount: 120, category: ['Food', 'Groceries'] },
      { transaction_id: '6', date: '2024-01-12', name: 'Uber', amount: 45, category: ['Transportation'] },
      { transaction_id: '7', date: '2024-01-18', name: 'Netflix', amount: 15, category: ['Entertainment', 'Subscription'] },
    ],
    accounts: [
      { account_id: 'acc1', name: 'Checking', type: 'depository', balances: { current: 3920 } }
    ]
  };
}

function getDummyBalance() {
  return {
    accounts: [
      { account_id: 'acc1', name: 'Checking', type: 'depository', balances: { current: 3920, available: 3920 } },
      { account_id: 'acc2', name: 'Savings', type: 'depository', balances: { current: 6000, available: 6000 } }
    ]
  };
}

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Plaid environment: ${process.env.PLAID_ENV || 'sandbox'}`);
});