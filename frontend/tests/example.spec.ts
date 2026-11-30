import { test, expect } from '@playwright/test';

const USERS = {
  buyer: {
    email: 'buyer@marketplace.test',
    password: 'buyer1234',
  },
  seller: {
    email: 'seller@marketplace.test',
    password: 'seller1234',
  },
  admin: {
    email: 'admin@marketplace.test',
    password: 'admin1234',
  },
};

async function login(page, { email, password }) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/');
}

test('Should load the homepage', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('body')).toBeVisible();
});

test.describe('Authentication & Registration', () => {
  test('Should load the register page', async ({ page }) => {
    await page.goto('/register');
    await expect(page).toHaveURL('/register');
    await expect(page.getByRole('heading', { name: 'Register' })).toBeVisible();
  });

  test('Should be able to register a new user', async ({ page }) => {
    const suffix = Date.now();
    const username = `newuser_${suffix}`;
    const email = `newuser_${suffix}@marketplace.test`;

    await page.goto('/register');
    await page.getByLabel('Username').fill(username);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password:', { exact: true }).fill('newuser1234');
    await page.getByLabel('Confirm Password:', { exact: true }).fill('newuser1234');
    await page.getByRole('checkbox', { name: 'Buyer' }).check();
    await page.getByRole('button', { name: 'Register' }).click();

    await expect(page).toHaveURL('/');
  });

  test('Should load the login page', async ({ page }) => {
    await page.goto('/login');
    await expect(page).toHaveURL('/login');
    await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  });

  test('Should log in successfully', async ({ page }) => {
    await login(page, USERS.buyer);
  });
});

test.describe('Buyer Flow', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, USERS.buyer);
  });

  test('Should load the listings page', async ({ page }) => {
    await page.goto('/listings');
    await expect(page).toHaveURL('/listings');
    await expect(page.getByRole('heading', { name: 'Listings', level: 1 })).toBeVisible();
  });

  test('Should be able to add an existing listing to cart', async ({ page }) => {
    await page.goto('/listings');

    const firstListing = page.locator('a[href*="/listings/"]').first();
    await expect(firstListing).toBeVisible();
    await firstListing.click();

    await expect(page).toHaveURL(/\/listings\/[^/]+$/);
    await page.getByRole('button', { name: 'Add to Cart' }).click();
    await expect(page.getByText('Added to cart')).toBeVisible();
  });

  test('Should be able to access cart page', async ({ page }) => {
    await page.goto('/buyer/cart');
    await expect(page).toHaveURL('/buyer/cart');
    await expect(page.getByRole('heading', { name: 'Your Cart', level: 1 })).toBeVisible();
  });

  test('Should be able to checkout cart', async ({ page }) => {
    await page.goto('/buyer/cart');
    await expect(page).toHaveURL('/buyer/cart');

    await page.getByRole('button', { name: 'Checkout' }).click();
    await expect(page).toHaveURL('/checkout');
  });
});

test.describe('Seller Flow', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, USERS.seller);
  });

  test('Should be able to access listing creation page', async ({ page }) => {
    await page.goto('/listings/new');
    await expect(page).toHaveURL('/listings/new');
    await expect(
      page.getByRole('heading', { name: 'Create a New Listing', level: 1 })
    ).toBeVisible();
  });

  test('Should be able to create a new listing', async ({ page }) => {
    await page.goto('/listings/new');

    await page.getByLabel('Listing Title').fill('Test Listing');
    await page.getByLabel('Description').fill('This is a test listing.');
    await page.getByLabel('Price').fill('100');
    await page.getByRole('button', { name: /Publish Listing/ }).click();

    await expect(page).toHaveURL(/\/listings\/[^/]+$/);
    await expect(page.getByRole('heading', { name: 'Test Listing', level: 1 })).toBeVisible();
  });
});

test.describe('Admin Flow', () => {
  test('Should be able to remove a listing', async ({ page }) => {
    await login(page, USERS.admin);
    await page.goto('/listings');

    const targetListing = page.locator('a[href*="/listings/"]').filter({ hasText: 'Test Listing' }).first();
    await expect(targetListing).toBeVisible();
    await targetListing.click();

    await expect(page).toHaveURL(/\/listings\/[^/]+$/);
    await page.getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByText('Listing removed')).toBeVisible();
  });

  test('Should be able to view users', async ({ page }) => {
    await login(page, USERS.admin);
    await page.goto('/users');
    await expect(page).toHaveURL('/users');
    await expect(page.getByRole('heading', { name: 'Users', level: 1 })).toBeVisible();
  });
});