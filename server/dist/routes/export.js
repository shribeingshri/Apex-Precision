"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportRouter = void 0;
const express_1 = require("express");
const db_1 = require("../utils/db");
const auth_1 = require("../middleware/auth");
const authorization_1 = require("../services/authorization");
const audit_1 = require("../utils/audit");
const csv_stringify_1 = require("csv-stringify");
exports.exportRouter = (0, express_1.Router)();
exports.exportRouter.get('/invoices', auth_1.authenticateToken, (0, auth_1.requirePermission)('EXPORT_FINANCE'), async (req, res) => {
    try {
        (0, authorization_1.assertPermission)(req.user, 'EXPORT_FINANCE');
        const invoices = await db_1.prisma.invoice.findMany({
            include: {
                client: { select: { companyName: true, clientCode: true } },
                project: { select: { projectCode: true } },
            },
            orderBy: { invoiceDate: 'desc' },
        });
        const rows = invoices.map((inv) => ({
            'Invoice Number': inv.invoiceNumber,
            'Client Code': inv.client.clientCode,
            'Client Name': inv.client.companyName,
            'Project Code': inv.project?.projectCode || 'N/A',
            'Invoice Date': inv.invoiceDate.toISOString().split('T')[0],
            'Due Date': inv.dueDate.toISOString().split('T')[0],
            'Subtotal (INR)': inv.subtotal.toString(),
            'Tax Amount (INR)': inv.taxAmount.toString(),
            'Total Amount (INR)': inv.totalAmount.toString(),
            'Amount Received (INR)': inv.amountReceived.toString(),
            'Outstanding Balance (INR)': inv.outstandingBalance.toString(),
            'Payment Status': inv.status,
        }));
        await (0, audit_1.logActivity)({
            userId: req.user.id,
            userName: req.user.fullName,
            action: 'EXPORT_INVOICES',
            entity: 'Invoice',
            entityId: 'CSV_EXPORT',
            details: `Exported ${rows.length} invoice records to CSV`,
            ipAddress: req.ip,
        });
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename="invoices_export.csv"');
        (0, csv_stringify_1.stringify)(rows, { header: true }).pipe(res);
    }
    catch (err) {
        res.status(500).json({ error: 'EXPORT_ERROR', message: err.message });
    }
});
exports.exportRouter.get('/payments', auth_1.authenticateToken, (0, auth_1.requirePermission)('EXPORT_FINANCE'), async (req, res) => {
    try {
        (0, authorization_1.assertPermission)(req.user, 'EXPORT_FINANCE');
        const payments = await db_1.prisma.payment.findMany({
            include: {
                client: { select: { companyName: true, clientCode: true } },
                invoice: { select: { invoiceNumber: true } },
            },
            orderBy: { paymentDate: 'desc' },
        });
        const rows = payments.map((p) => ({
            'Payment Number': p.paymentNumber,
            'Client Code': p.client.clientCode,
            'Client Name': p.client.companyName,
            'Invoice Number': p.invoice?.invoiceNumber || 'ADVANCE',
            'Payment Date': p.paymentDate.toISOString().split('T')[0],
            'Amount (INR)': p.amount.toString(),
            'TDS (INR)': p.tdsAmount.toString(),
            'Net Cash Received (INR)': p.netCashReceived?.toString() || p.amount.toString(),
            'Method': p.paymentMethod,
            'Reference': p.transactionReference || 'N/A',
            'Status': p.status,
        }));
        await (0, audit_1.logActivity)({
            userId: req.user.id,
            userName: req.user.fullName,
            action: 'EXPORT_PAYMENTS',
            entity: 'Payment',
            entityId: 'CSV_EXPORT',
            details: `Exported ${rows.length} payment records to CSV`,
            ipAddress: req.ip,
        });
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename="payments_export.csv"');
        (0, csv_stringify_1.stringify)(rows, { header: true }).pipe(res);
    }
    catch (err) {
        res.status(500).json({ error: 'EXPORT_ERROR', message: err.message });
    }
});
exports.exportRouter.get('/payroll', auth_1.authenticateToken, (0, auth_1.requirePermission)('VIEW_PAYROLL'), (0, auth_1.requirePermission)('EXPORT_FINANCE'), async (req, res) => {
    try {
        (0, authorization_1.assertPermission)(req.user, 'VIEW_PAYROLL');
        (0, authorization_1.assertPermission)(req.user, 'EXPORT_FINANCE');
        const records = await db_1.prisma.payrollRecord.findMany({
            include: {
                employee: { select: { employeeCode: true, name: true, designation: true } },
            },
            orderBy: { payrollPeriod: 'desc' },
        });
        const rows = records.map((r) => ({
            'Payroll Number': r.payrollNumber,
            'Period': r.payrollPeriod,
            'Employee Code': r.employee.employeeCode,
            'Employee Name': r.employee.name,
            'Designation': r.employee.designation,
            'Basic Salary (INR)': r.basicSalary.toString(),
            'Allowances (INR)': r.allowances.toString(),
            'Bonus (INR)': r.bonus.toString(),
            'Overtime (INR)': r.overtime.toString(),
            'Deductions (INR)': r.deductions.toString(),
            'Net Salary (INR)': r.netSalary.toString(),
            'Status': r.status,
        }));
        await (0, audit_1.logActivity)({
            userId: req.user.id,
            userName: req.user.fullName,
            action: 'EXPORT_PAYROLL',
            entity: 'PayrollRecord',
            entityId: 'CSV_EXPORT',
            details: `Exported ${rows.length} confidential payroll records to CSV`,
            ipAddress: req.ip,
        });
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename="payroll_export.csv"');
        (0, csv_stringify_1.stringify)(rows, { header: true }).pipe(res);
    }
    catch (err) {
        res.status(500).json({ error: 'EXPORT_ERROR', message: err.message });
    }
});
exports.exportRouter.get('/clients', auth_1.authenticateToken, (0, auth_1.requirePermission)('EXPORT_DATA'), (0, auth_1.requirePermission)('VIEW_CLIENTS'), async (req, res) => {
    try {
        (0, authorization_1.assertPermission)(req.user, 'EXPORT_DATA');
        const clients = await db_1.prisma.client.findMany({
            where: { isArchived: false },
            orderBy: { companyName: 'asc' },
        });
        const rows = clients.map((c) => ({
            'Client Code': c.clientCode,
            'Company Name': c.companyName,
            'Contact Person': c.contactPerson,
            'Email': c.email,
            'Phone': c.phone,
            'GSTIN': c.gstin || 'N/A',
            'Industry': c.industry || 'N/A',
            'Status': c.status,
        }));
        await (0, audit_1.logActivity)({
            userId: req.user.id,
            userName: req.user.fullName,
            action: 'EXPORT_CLIENTS',
            entity: 'Client',
            entityId: 'CSV_EXPORT',
            details: `Exported ${rows.length} client directory records to CSV`,
            ipAddress: req.ip,
        });
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename="clients_export.csv"');
        (0, csv_stringify_1.stringify)(rows, { header: true }).pipe(res);
    }
    catch (err) {
        res.status(500).json({ error: 'EXPORT_ERROR', message: err.message });
    }
});
exports.exportRouter.get('/production', auth_1.authenticateToken, (0, auth_1.requirePermission)('EXPORT_DATA'), (0, auth_1.requirePermission)('VIEW_PRODUCTION'), async (req, res) => {
    try {
        (0, authorization_1.assertPermission)(req.user, 'EXPORT_DATA');
        const records = await db_1.prisma.productionRecord.findMany({
            include: {
                project: { select: { projectCode: true, name: true } },
                assignedEmployee: { select: { name: true } },
            },
            orderBy: { productionDate: 'desc' },
        });
        const rows = records.map((r) => ({
            'Batch Number': r.batchNumber,
            'Project Code': r.project.projectCode,
            'Product': r.product,
            'Planned Qty': r.plannedQty,
            'Produced Qty': r.producedQty,
            'Production Date': r.productionDate.toISOString().split('T')[0],
            'Shift': r.shift || 'N/A',
            'Machine Line': r.machineLine || 'N/A',
            'Supervisor': r.assignedEmployee?.name || 'N/A',
            'Material Cost (INR)': r.materialCost.toString(),
            'Labour Cost (INR)': r.labourCost.toString(),
            'Other Cost (INR)': r.otherCost.toString(),
        }));
        await (0, audit_1.logActivity)({
            userId: req.user.id,
            userName: req.user.fullName,
            action: 'EXPORT_PRODUCTION',
            entity: 'ProductionRecord',
            entityId: 'CSV_EXPORT',
            details: `Exported ${rows.length} production records to CSV`,
            ipAddress: req.ip,
        });
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename="production_export.csv"');
        (0, csv_stringify_1.stringify)(rows, { header: true }).pipe(res);
    }
    catch (err) {
        res.status(500).json({ error: 'EXPORT_ERROR', message: err.message });
    }
});
exports.exportRouter.get('/deliveries', auth_1.authenticateToken, (0, auth_1.requirePermission)('EXPORT_DATA'), (0, auth_1.requirePermission)('VIEW_DELIVERY'), async (req, res) => {
    try {
        (0, authorization_1.assertPermission)(req.user, 'EXPORT_DATA');
        const deliveries = await db_1.prisma.delivery.findMany({
            include: {
                project: { select: { projectCode: true } },
                client: { select: { companyName: true } },
            },
            orderBy: { dispatchDate: 'desc' },
        });
        const rows = deliveries.map((d) => ({
            'Delivery Number': d.deliveryNumber,
            'Project Code': d.project.projectCode,
            'Client Name': d.client.companyName,
            'Product': d.product,
            'Delivery Qty': d.deliveryQty,
            'Dispatch Date': d.dispatchDate.toISOString().split('T')[0],
            'Expected Arrival': d.expectedArrivalDate.toISOString().split('T')[0],
            'Actual Delivery': d.actualDeliveryDate
                ? d.actualDeliveryDate.toISOString().split('T')[0]
                : 'Pending',
            'Transport Reference': d.transportReference || 'N/A',
            'Vehicle Details': d.vehicleDetails || 'N/A',
            'Delivery Status': d.status,
        }));
        await (0, audit_1.logActivity)({
            userId: req.user.id,
            userName: req.user.fullName,
            action: 'EXPORT_DELIVERIES',
            entity: 'Delivery',
            entityId: 'CSV_EXPORT',
            details: `Exported ${rows.length} delivery records to CSV`,
            ipAddress: req.ip,
        });
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename="deliveries_export.csv"');
        (0, csv_stringify_1.stringify)(rows, { header: true }).pipe(res);
    }
    catch (err) {
        res.status(500).json({ error: 'EXPORT_ERROR', message: err.message });
    }
});
