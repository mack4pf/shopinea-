import { Resend } from 'resend';

const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const VERIFIED_MAIL_DOMAIN = process.env.RESEND_MAIL_DOMAIN || 'shoplinea.shop';
const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || `support@${VERIFIED_MAIL_DOMAIN}`;
const DEFAULT_FROM_EMAIL = process.env.RESEND_FROM_EMAIL || `support@${VERIFIED_MAIL_DOMAIN}`;
const DEFAULT_FROM_NAME = process.env.RESEND_FROM_NAME || 'Shoplinea Support';
const defaultFrom = `${DEFAULT_FROM_NAME} <${DEFAULT_FROM_EMAIL}>`;
const resend = new Resend(RESEND_API_KEY);

function normalizeFromAddress(value?: string) {
    const fromValue = value || defaultFrom;
    return fromValue
        .replace(/@shoplinea\.pro\b/gi, `@${VERIFIED_MAIL_DOMAIN}`)
        .replace(/@Shoplinea\.pro\b/gi, `@${VERIFIED_MAIL_DOMAIN}`)
        .replace(/@Shoplinea\.shop\b/gi, `@${VERIFIED_MAIL_DOMAIN}`);
}

export async function sendEmail({
    to,
    subject,
    html,
    from = defaultFrom,
}: {
    to: string;
    subject: string;
    html: string;
    from?: string;
}) {
    try {
        if (!RESEND_API_KEY) {
            return { error: new Error('RESEND_API_KEY is not configured.') };
        }
        if (!to || !subject || !html) {
            return { error: new Error('Email requires to, subject, and html.') };
        }

        const { data, error } = await resend.emails.send({
            from: normalizeFromAddress(from),
            to,
            subject,
            html,
            replyTo: SUPPORT_EMAIL,
        });

        if (error) {
            console.error('Resend error:', error);
            return { error };
        }

        return { data };
    } catch (error) {
        console.error('Email sending error:', error);
        return { error };
    }
}

const baseTemplate = (content: string) => `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background-color: #f9fafb; margin: 0; padding: 40px 0; }
    .container { max-width: 560px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
    .header { background: linear-gradient(135deg, #0284c7 0%, #65a30d 100%); padding: 32px 40px; text-align: left; }
    .header h1 { margin: 0; color: #ffffff; font-size: 20px; font-weight: 700; letter-spacing: -0.5px; }
    .header p { margin: 4px 0 0 0; color: #a1a1aa; font-size: 12px; font-weight: 500; text-transform: uppercase; letter-spacing: 1px; }
    .content { padding: 40px; }
    .content h2 { color: #111827; font-size: 24px; font-weight: 700; margin: 0 0 24px 0; letter-spacing: -0.5px; }
    .content p { color: #4b5563; font-size: 15px; line-height: 1.6; margin: 0 0 20px 0; }
    .footer { padding: 32px 40px; text-align: left; border-top: 1px solid #e5e7eb; background-color: #f9fafb; }
    .footer p { margin: 0; color: #9ca3af; font-size: 13px; line-height: 1.5; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 9999px; background-color: #f3f4f6; color: #374151; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; }
    .box { background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 24px; margin-bottom: 24px; }
    .button { display: inline-block; background-color: #050505; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 600; font-size: 14px; margin-top: 8px; }
</style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>Shoplinea</h1>
            <p>Merchant Portal</p>
        </div>
        <div class="content">
            ${content}
        </div>
        <div class="footer">
            <p><strong>Shoplinea</strong><br/>
            This email was sent automatically by Shoplinea Support. Reply to ${SUPPORT_EMAIL}.<br/>
            &copy; 2026 Shoplinea.pro. All rights reserved.</p>
        </div>
    </div>
</body>
</html>
`;

export const getVerificationEmailHtml = (code: string) => baseTemplate(`
    <span class="badge" style="margin-bottom: 16px;">Security Verification</span>
    <h2>Verification Code</h2>
    <p>We received a request to verify your account. Please use the verification code below to proceed.</p>
    
    <div class="box" style="text-align: center; border-color: #2563eb; background-color: #eff6ff;">
        <p style="text-transform: uppercase; font-size: 11px; font-weight: 700; color: #2563eb; margin-bottom: 8px; letter-spacing: 1px;">Verification Code</p>
        <span style="font-size: 42px; font-weight: 800; letter-spacing: 8px; color: #1e3a8a;">${code}</span>
    </div>
    
    <p style="font-size: 13px; color: #6b7280;">If you did not initiate this request, please contact Shoplinea Support immediately.</p>
`);

export const getProductAddedEmailHtml = (userName: string, products: any[]) => baseTemplate(`
    <span class="badge" style="margin-bottom: 16px;">Products Added</span>
    <h2>Products Successfully Linked</h2>
    <p>Hello ${userName},</p>
    <p>We have successfully linked new products to your store. Your inventory reflects the following additions:</p>
    
    <div class="box" style="padding: 0;">
        ${products.map((p, i) => `
            <div style="padding: 16px 24px; border-bottom: ${i === products.length - 1 ? 'none' : '1px solid #e5e7eb'}; display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <strong style="color: #111827; font-size: 15px;">${p.name}</strong>
                    <div style="color: #6b7280; font-size: 13px; margin-top: 4px;">Cost: <span style="font-family: monospace;">$${p.price}</span></div>
                </div>
                <div style="text-align: right;">
                    <span style="display: inline-block; background: #ecfdf5; color: #047857; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; letter-spacing: 0.5px;">READY</span><br/>
                    <strong style="color: #111827; font-size: 15px;">$${p.resellPrice}</strong>
                </div>
            </div>
        `).join('')}
    </div>
    
    <p>Your supplier connections have been updated. When a buyer checks out on your store, fulfillment will be managed automatically.</p>
    <a href="https://shoplinea.pro/dashboard" style="color: white" class="button">Access Dashboard</a>
`);

export const getPurchaseDetailsEmailHtml = (storeName: string, buyerName: string, orderTotal: number, itemNames: string) => baseTemplate(`
    <span class="badge" style="background-color: #dcfce7; color: #166534; margin-bottom: 16px;">New Order</span>
    <h2>New Sale Completed!</h2>
    <p>Congratulations, ${storeName}.</p>
    <p>A buyer (<strong>${buyerName}</strong>) has just completed a transaction on your store.</p>
    
    <div class="box" style="border-left: 4px solid #10b981;">
        <p style="margin: 0; font-size: 14px; font-weight: 500; color: #4b5563; margin-bottom: 12px;"><strong>Ordered Items:</strong> ${itemNames}</p>
        <p style="margin: 0; font-size: 28px; font-weight: 800; color: #111827;">Total: $${orderTotal.toLocaleString()}</p>
    </div>
    
    <p>The payment has been secured and the fulfillment team has been notified. <strong>Log into your dashboard to manage shipment and collect your profit.</strong></p>
    <a href="https://shoplinea.pro/dashboard/orders" style="color: white" class="button">View Order</a>
`);

export const getDepositDetailsEmailHtml = (userName: string, amount: number, method: string) => {
    const addresses = {
        crypto: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F (USDT BEP20/ERC20)",
        paypal: "payments@shoplinea.shop",
        card: "payments@shoplinea.shop"
    };
    
    return baseTemplate(`
        <span class="badge" style="margin-bottom: 16px;">Wallet Funding</span>
        <h2>Pending Action: Wallet Deposit</h2>
        <p>Hello ${userName},</p>
        <p>You have initiated a deposit to fund your marketing wallet. Your request for <strong>$${amount}</strong> is currently pending processing via <strong>${method.toUpperCase()}</strong>.</p>
        
        <div class="box" style="background-color: #fafafa;">
            <p style="font-size: 11px; font-weight: 700; color: #6b7280; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 8px;">Payment Details</p>
            <p style="margin: 0; font-family: monospace; font-size: 16px; font-weight: 700; color: #111827; word-break: break-all;">
                ${(addresses as any)[method] || addresses.crypto}
            </p>
        </div>
        
        <p style="font-size: 13px; color: #b91c1c; font-weight: 600;">Action Required: Send exactly $${amount}. Returning to the dashboard and clicking "I'VE SENT PAYMENT" initiates the verification process.</p>
        <p style="font-size: 13px; color: #6b7280;">Payment verification usually takes up to 10 minutes.</p>
    `);
};

export const getAdminCustomEmailHtml = (customBody: string, subjectTitle: string) => baseTemplate(`
    <span class="badge" style="background-color: #fce7f3; color: #9d174d; margin-bottom: 16px;">Notification</span>
    <h2>${subjectTitle}</h2>
    
    <div style="font-size: 15px; color: #374151; line-height: 1.6; padding-top: 10px;">
        ${customBody.split('\n').map(p => `<p>${p}</p>`).join('')}
    </div>
    
    <div style="margin-top: 32px; padding-top: 24px; border-top: 1px solid #e5e7eb;">
        <p style="font-size: 13px; color: #6b7280; margin: 0;">This email was sent by the Shoplinea Support Team.</p>
    </div>
`);

const escapeMailHtml = (value: unknown) => String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const getAccountDebitEmailHtml = ({
    userName,
    amount,
    accountLabel,
    reason,
    payoutDetails,
    reference,
    balanceBefore,
    balanceAfter,
}: {
    userName: string;
    amount: number;
    accountLabel: string;
    reason: string;
    payoutDetails?: string;
    reference: string;
    balanceBefore: number;
    balanceAfter: number;
}) => {
    const money = (value: number) => `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    return baseTemplate(`
        <span class="badge" style="background-color: #fee2e2; color: #991b1b; margin-bottom: 16px;">Account Update</span>
        <h2>Your account balance was debited</h2>
        <p>Hello ${escapeMailHtml(userName || "Merchant")},</p>
        <p>A debit of <strong>${money(amount)}</strong> was applied to your <strong>${escapeMailHtml(accountLabel)}</strong>.</p>
        <div class="box">
            <p><strong>Reason:</strong> ${escapeMailHtml(reason)}</p>
            ${payoutDetails ? `<p><strong>Payout details:</strong> ${escapeMailHtml(payoutDetails)}</p>` : ""}
            <p><strong>Balance before:</strong> ${money(balanceBefore)}</p>
            <p><strong>Balance after:</strong> ${money(balanceAfter)}</p>
            <p><strong>Transaction reference:</strong> ${escapeMailHtml(reference)}</p>
        </div>
        <p>If you have questions about this account debit, please contact Shoplinea Support.</p>
        <a href="https://shoplinea.pro/dashboard/wallet" style="color: white" class="button">View Wallet</a>
    `);
};

export const getWelcomeEmailHtml = (userName: string) => baseTemplate(`
    <span class="badge" style="margin-bottom: 16px;">Welcome</span>
    <h2>Your Shoplinea account is ready</h2>
    <p>Hello ${userName || "there"},</p>
    <p>Your account has been created successfully. You can now build stores, add products, track orders, manage ads, and follow payment updates from your dashboard.</p>
    <a href="https://shoplinea.pro/dashboard" style="color: white" class="button">Open Dashboard</a>
`);

export const getOrderPlacedEmailHtml = (buyerName: string, productName: string, orderId: string, total: number) => baseTemplate(`
    <span class="badge" style="background-color: #dcfce7; color: #166534; margin-bottom: 16px;">Order Placed</span>
    <h2>We received your order</h2>
    <p>Hello ${buyerName || "there"},</p>
    <p>Your order for <strong>${productName || "your item"}</strong> has been created and is now in the order workflow.</p>
    <div class="box">
        <p><strong>Order:</strong> #${orderId}</p>
        <p><strong>Total:</strong> $${Number(total || 0).toLocaleString()}</p>
    </div>
    <a href="https://shoplinea.pro/buyer-orders" style="color: white" class="button">Track Order</a>
`);

export const getPaymentStatusEmailHtml = (buyerName: string, productName: string, status: string, note = "") => baseTemplate(`
    <span class="badge" style="margin-bottom: 16px;">Payment Update</span>
    <h2>Payment ${status}</h2>
    <p>Hello ${buyerName || "there"},</p>
    <p>Your payment for <strong>${productName || "your order"}</strong> is now marked as <strong>${status}</strong>.</p>
    ${note ? `<div class="box"><p>${note}</p></div>` : ""}
    <a href="https://shoplinea.pro/buyer-orders" style="color: white" class="button">View Order</a>
`);

export const getShipmentUpdateEmailHtml = (buyerName: string, productName: string, courier = "", trackingNumber = "", estimatedDelivery = "") => baseTemplate(`
    <span class="badge" style="background-color: #dbeafe; color: #1d4ed8; margin-bottom: 16px;">Shipment Update</span>
    <h2>Your order is moving</h2>
    <p>Hello ${buyerName || "there"},</p>
    <p>Your order for <strong>${productName || "your item"}</strong> has a new delivery update.</p>
    <div class="box">
        ${courier ? `<p><strong>Courier:</strong> ${courier}</p>` : ""}
        ${trackingNumber ? `<p><strong>Tracking number:</strong> ${trackingNumber}</p>` : ""}
        ${estimatedDelivery ? `<p><strong>Estimated delivery:</strong> ${estimatedDelivery}</p>` : ""}
    </div>
    <a href="https://shoplinea.pro/buyer-orders" style="color: white" class="button">Track Package</a>
`);

export const getSupportReplyEmailHtml = (userName: string, replySummary: string) => baseTemplate(`
    <span class="badge" style="background-color: #fce7f3; color: #9d174d; margin-bottom: 16px;">Support Reply</span>
    <h2>Support has replied</h2>
    <p>Hello ${userName || "there"},</p>
    <div class="box"><p>${replySummary || "A support reply is available in your dashboard."}</p></div>
    <a href="https://shoplinea.pro/dashboard/support" style="color: white" class="button">Open Support</a>
`);

export const getWithdrawalCodeEmailHtml = (userName: string, code: string) => baseTemplate(`
    <span class="badge" style="margin-bottom: 16px;">Withdrawal Verification</span>
    <h2>Your withdrawal code</h2>
    <p>Hello ${userName || "there"},</p>
    <p>Use the code below to continue your withdrawal verification.</p>
    <div class="box" style="text-align: center; border-color: #059669; background-color: #ecfdf5;">
        <span style="font-size: 38px; font-weight: 800; letter-spacing: 8px; color: #065f46;">${code}</span>
    </div>
`);
