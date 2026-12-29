import { NextResponse } from 'next/server';
import { sendEmail, getVerificationEmailHtml, getProductAddedEmailHtml, getDepositDetailsEmailHtml, getPurchaseDetailsEmailHtml, getAdminCustomEmailHtml, getAccountDebitEmailHtml } from '@/lib/mail';

export async function POST(req: Request) {
    try {
        const { type, to, data, from } = await req.json();

        let subject = '';
        let html = '';

        switch (type) {
            case 'verification':
                subject = 'Action Required: Verify Account';
                html = getVerificationEmailHtml(data.code);
                break;
            case 'product-added':
                subject = 'Products Successfully Deployed - Shoplinea';
                html = getProductAddedEmailHtml(data.userName, data.products);
                break;
            case 'deposit':
                subject = 'Pending Action: Deposit Funding';
                html = getDepositDetailsEmailHtml(data.userName, data.amount, data.method);
                break;
            case 'purchase':
                subject = 'New Sale Completed - Action Required';
                html = getPurchaseDetailsEmailHtml(data.storeName, data.buyerName, data.orderTotal, data.itemNames);
                break;
            case 'custom':
                subject = data.subject || 'Admin Notification - Shoplinea';
                html = getAdminCustomEmailHtml(data.html || 'No content provided.', subject);
                break;
            case 'account-debit':
                if (
                    typeof data?.userName !== 'string'
                    || typeof data?.amount !== 'number'
                    || !Number.isFinite(data.amount)
                    || data.amount <= 0
                    || typeof data?.accountLabel !== 'string'
                    || !['Available Payout Balance', 'Buying Wallet', 'Ads Budget'].includes(data.accountLabel)
                    || typeof data?.reason !== 'string'
                    || !data.reason.trim()
                    || typeof data?.reference !== 'string'
                    || typeof data?.balanceBefore !== 'number'
                    || !Number.isFinite(data.balanceBefore)
                    || data.balanceBefore < 0
                    || typeof data?.balanceAfter !== 'number'
                    || !Number.isFinite(data.balanceAfter)
                    || data.balanceAfter < 0
                    || Math.round(data.amount * 100) / 100 !== data.amount
                    || Math.round((data.balanceBefore - data.amount) * 100) / 100 !== data.balanceAfter
                ) {
                    return NextResponse.json({ error: 'Invalid account debit email details.' }, { status: 400 });
                }
                subject = 'Your Shoplinea account balance was debited';
                html = getAccountDebitEmailHtml({
                    userName: data.userName.slice(0, 120),
                    amount: data.amount,
                    accountLabel: data.accountLabel.slice(0, 80),
                    reason: data.reason.slice(0, 500),
                    payoutDetails: typeof data.payoutDetails === 'string' ? data.payoutDetails.slice(0, 200) : '',
                    reference: data.reference.slice(0, 120),
                    balanceBefore: data.balanceBefore,
                    balanceAfter: data.balanceAfter,
                });
                break;
            default:
                return NextResponse.json({ error: 'Invalid email type' }, { status: 400 });
        }

        const result = await sendEmail({ to, subject, html, from });

        if (result.error) {
            return NextResponse.json({ error: 'Failed to send email' }, { status: 500 });
        }

        return NextResponse.json({ success: true, data: result.data });
    } catch (error) {
        console.error('API Error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
