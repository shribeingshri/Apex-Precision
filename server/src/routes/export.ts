import { Router, Request, Response } from 'express';
import { prisma } from '../utils/db';
import { authenticateToken, requirePermission } from '../middleware/auth';
import { assertPermission } from '../services/authorization';
import { logActivity } from '../utils/audit';
import { stringify } from 'csv-stringify';

export const exportRouter = Router();

exportRouter.get(
  '/invoices',
  authenticateToken,
  requirePermission('EXPORT_FINANCE'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      assertPermission(req.user, 'EXPORT_FINANCE');
      const invoices = await prisma.invoice.findMany({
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

      await logActivity({
        userId: req.user!.id,
        userName: req.user!.fullName,
        action: 'EXPORT_INVOICES',
        entity: 'Invoice',
        entityId: 'CSV_EXPORT',
        details: `Exported ${rows.length} invoice records to CSV`,
        ipAddress: req.ip,
      });

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="invoices_export.csv"');
      stringify(rows, { header: true }).pipe(res);
    } catch (err: any) {
      res.status(500).json({ error: 'EXPORT_ERROR', message: err.message });
    }
  }
);

exportRouter.get(
  '/payments',
  authenticateToken,
  requirePermission('EXPORT_FINANCE'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      assertPermission(req.user, 'EXPORT_FINANCE');
      const payments = await prisma.payment.findMany({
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

      await logActivity({
        userId: req.user!.id,
        userName: req.user!.fullName,
        action: 'EXPORT_PAYMENTS',
        entity: 'Payment',
        entityId: 'CSV_EXPORT',
        details: `Exported ${rows.length} payment records to CSV`,
        ipAddress: req.ip,
      });

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="payments_export.csv"');
      stringify(rows, { header: true }).pipe(res);
    } catch (err: any) {
      res.status(500).json({ error: 'EXPORT_ERROR', message: err.message });
    }
  }
);

exportRouter.get(
  '/payroll',
  authenticateToken,
  requirePermission('VIEW_PAYROLL'),
  requirePermission('EXPORT_FINANCE'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      assertPermission(req.user, 'VIEW_PAYROLL');
      assertPermission(req.user, 'EXPORT_FINANCE');
      const records = await prisma.payrollRecord.findMany({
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

      await logActivity({
        userId: req.user!.id,
        userName: req.user!.fullName,
        action: 'EXPORT_PAYROLL',
        entity: 'PayrollRecord',
        entityId: 'CSV_EXPORT',
        details: `Exported ${rows.length} confidential payroll records to CSV`,
        ipAddress: req.ip,
      });

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="payroll_export.csv"');
      stringify(rows, { header: true }).pipe(res);
    } catch (err: any) {
      res.status(500).json({ error: 'EXPORT_ERROR', message: err.message });
    }
  }
);

exportRouter.get(
  '/clients',
  authenticateToken,
  requirePermission('EXPORT_DATA'),
  requirePermission('VIEW_CLIENTS'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      assertPermission(req.user, 'EXPORT_DATA');
      const clients = await prisma.client.findMany({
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

      await logActivity({
        userId: req.user!.id,
        userName: req.user!.fullName,
        action: 'EXPORT_CLIENTS',
        entity: 'Client',
        entityId: 'CSV_EXPORT',
        details: `Exported ${rows.length} client directory records to CSV`,
        ipAddress: req.ip,
      });

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="clients_export.csv"');
      stringify(rows, { header: true }).pipe(res);
    } catch (err: any) {
      res.status(500).json({ error: 'EXPORT_ERROR', message: err.message });
    }
  }
);

exportRouter.get(
  '/production',
  authenticateToken,
  requirePermission('EXPORT_DATA'),
  requirePermission('VIEW_PRODUCTION'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      assertPermission(req.user, 'EXPORT_DATA');
      const records = await prisma.productionRecord.findMany({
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

      await logActivity({
        userId: req.user!.id,
        userName: req.user!.fullName,
        action: 'EXPORT_PRODUCTION',
        entity: 'ProductionRecord',
        entityId: 'CSV_EXPORT',
        details: `Exported ${rows.length} production records to CSV`,
        ipAddress: req.ip,
      });

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="production_export.csv"');
      stringify(rows, { header: true }).pipe(res);
    } catch (err: any) {
      res.status(500).json({ error: 'EXPORT_ERROR', message: err.message });
    }
  }
);

exportRouter.get(
  '/deliveries',
  authenticateToken,
  requirePermission('EXPORT_DATA'),
  requirePermission('VIEW_DELIVERY'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      assertPermission(req.user, 'EXPORT_DATA');
      const deliveries = await prisma.delivery.findMany({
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

      await logActivity({
        userId: req.user!.id,
        userName: req.user!.fullName,
        action: 'EXPORT_DELIVERIES',
        entity: 'Delivery',
        entityId: 'CSV_EXPORT',
        details: `Exported ${rows.length} delivery records to CSV`,
        ipAddress: req.ip,
      });

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="deliveries_export.csv"');
      stringify(rows, { header: true }).pipe(res);
    } catch (err: any) {
      res.status(500).json({ error: 'EXPORT_ERROR', message: err.message });
    }
  }
);
