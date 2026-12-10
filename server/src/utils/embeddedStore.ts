import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import bcrypt from 'bcryptjs';

type RecordRow = Record<string, any>;

interface RelationDef {
  kind: 'belongsTo' | 'hasOne' | 'hasMany';
  target: string;
  foreignKey: string;
  localKey?: string;
}

const MODEL_NAMES = [
  'user',
  'department',
  'employee',
  'lead',
  'client',
  'clientContact',
  'project',
  'projectAssignment',
  'productionRecord',
  'qualityInspection',
  'delivery',
  'invoice',
  'invoiceItem',
  'payment',
  'paymentAllocation',
  'expense',
  'payrollRecord',
  'retainer',
  'task',
  'taskComment',
  'conversation',
  'message',
  'emailLog',
  'activityLog',
  'notification',
  'systemSetting',
  'session',
  'userInvitation',
  'passwordResetToken',
  'permissionAuditLog',
] as const;

type ModelName = (typeof MODEL_NAMES)[number];

const MODEL_DEFAULTS: Partial<Record<ModelName, () => RecordRow>> = {
  user: () => ({
    role: 'EMPLOYEE',
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
    lastLoginAt: null,
    passwordChangedAt: null,
    mfaEnabled: false,
    mfaSecretEncrypted: null,
    mfaBackupCodes: [],
    facilityCode: null,
    departmentScopeId: null,
    businessUnit: null,
    customPermissions: [],
    employeeId: null,
  }),
  employee: () => ({
    managerId: null,
    status: 'ACTIVE',
    basicSalary: '0.00',
  }),
  lead: () => ({
    expectedQty: 1,
    estimatedValue: '0.00',
    status: 'NEW',
    convertedClientId: null,
  }),
  client: () => ({
    status: 'ACTIVE',
    isArchived: false,
    archivedAt: null,
  }),
  clientContact: () => ({
    isPrimary: false,
  }),
  project: () => ({
    uom: 'PCS',
    priority: 'MEDIUM',
    status: 'PLANNING',
    isArchived: false,
    actualCompletionDate: null,
  }),
  productionRecord: () => ({
    materialCost: '0.00',
    labourCost: '0.00',
    otherCost: '0.00',
  }),
  qualityInspection: () => ({
    status: 'PENDING',
  }),
  delivery: () => ({
    status: 'PLANNED',
    actualDeliveryDate: null,
  }),
  invoice: () => ({
    discount: '0.00',
    taxRate: '18.00',
    amountReceived: '0.00',
    status: 'DRAFT',
  }),
  payment: () => ({
    paymentType: 'INVOICE_PAYMENT',
    tdsAmount: '0.00',
    bankCharges: '0.00',
    lateFee: '0.00',
    earlyDiscount: '0.00',
    paymentMethod: 'BANK_TRANSFER',
    status: 'COMPLETED',
    reversedAt: null,
    reversalReason: null,
  }),
  expense: () => ({
    category: 'RAW_MATERIALS',
    paymentMethod: 'BANK_TRANSFER',
    approvalStatus: 'PENDING',
  }),
  payrollRecord: () => ({
    allowances: '0.00',
    bonus: '0.00',
    overtime: '0.00',
    deductions: '0.00',
    paymentMethod: 'BANK_TRANSFER',
    status: 'DRAFT',
    paymentDate: null,
  }),
  retainer: () => ({
    billingFrequency: 'MONTHLY',
    estimatedDeliveryCosts: '0.00',
    status: 'ACTIVE',
  }),
  task: () => ({
    priority: 'MEDIUM',
    status: 'TODO',
    progress: 0,
  }),
  conversation: () => ({
    category: 'CLIENT',
  }),
  message: () => ({
    isInternal: false,
    isRead: false,
  }),
  emailLog: () => ({
    category: 'NOTIFICATION',
    status: 'SIMULATED',
  }),
  session: () => ({
    tokenFamily: crypto.randomUUID(),
    previousTokenHash: null,
    lastUsedAt: new Date(),
    revokedAt: null,
    revokeReason: null,
  }),
  userInvitation: () => ({
    role: 'EMPLOYEE',
    acceptedAt: null,
    revokedAt: null,
  }),
  passwordResetToken: () => ({
    usedAt: null,
  }),
};

const RELATIONS: Record<string, Record<string, RelationDef>> = {
  user: {
    employee: { kind: 'belongsTo', target: 'employee', foreignKey: 'employeeId' },
    sessions: { kind: 'hasMany', target: 'session', foreignKey: 'userId' },
    activityLogs: { kind: 'hasMany', target: 'activityLog', foreignKey: 'userId' },
    notifications: { kind: 'hasMany', target: 'notification', foreignKey: 'userId' },
    createdTasks: { kind: 'hasMany', target: 'task', foreignKey: 'createdById' },
    approvedExpenses: { kind: 'hasMany', target: 'expense', foreignKey: 'approvedById' },
  },
  department: {
    employees: { kind: 'hasMany', target: 'employee', foreignKey: 'departmentId' },
    invitations: { kind: 'hasMany', target: 'userInvitation', foreignKey: 'departmentId' },
  },
  employee: {
    department: { kind: 'belongsTo', target: 'department', foreignKey: 'departmentId' },
    manager: { kind: 'belongsTo', target: 'employee', foreignKey: 'managerId' },
    subordinates: { kind: 'hasMany', target: 'employee', foreignKey: 'managerId' },
    user: { kind: 'hasOne', target: 'user', foreignKey: 'employeeId' },
    tasks: { kind: 'hasMany', target: 'task', foreignKey: 'assignedEmployeeId' },
    projectAssignments: { kind: 'hasMany', target: 'projectAssignment', foreignKey: 'employeeId' },
    productionRecords: { kind: 'hasMany', target: 'productionRecord', foreignKey: 'assignedEmployeeId' },
    inspections: { kind: 'hasMany', target: 'qualityInspection', foreignKey: 'inspectorId' },
    deliveries: { kind: 'hasMany', target: 'delivery', foreignKey: 'assignedPersonnelId' },
    payrollRecords: { kind: 'hasMany', target: 'payrollRecord', foreignKey: 'employeeId' },
    retainers: { kind: 'hasMany', target: 'retainer', foreignKey: 'accountManagerId' },
  },
  lead: {
    assignedEmployee: { kind: 'belongsTo', target: 'employee', foreignKey: 'assignedEmployeeId' },
    convertedClient: { kind: 'belongsTo', target: 'client', foreignKey: 'convertedClientId' },
  },
  client: {
    accountManager: { kind: 'belongsTo', target: 'employee', foreignKey: 'accountManagerId' },
    convertedFromLead: { kind: 'hasOne', target: 'lead', foreignKey: 'convertedClientId' },
    contacts: { kind: 'hasMany', target: 'clientContact', foreignKey: 'clientId' },
    projects: { kind: 'hasMany', target: 'project', foreignKey: 'clientId' },
    deliveries: { kind: 'hasMany', target: 'delivery', foreignKey: 'clientId' },
    invoices: { kind: 'hasMany', target: 'invoice', foreignKey: 'clientId' },
    payments: { kind: 'hasMany', target: 'payment', foreignKey: 'clientId' },
    retainers: { kind: 'hasMany', target: 'retainer', foreignKey: 'clientId' },
    conversations: { kind: 'hasMany', target: 'conversation', foreignKey: 'clientId' },
    emailLogs: { kind: 'hasMany', target: 'emailLog', foreignKey: 'clientId' },
  },
  clientContact: {
    client: { kind: 'belongsTo', target: 'client', foreignKey: 'clientId' },
  },
  project: {
    client: { kind: 'belongsTo', target: 'client', foreignKey: 'clientId' },
    projectManager: { kind: 'belongsTo', target: 'employee', foreignKey: 'projectManagerId' },
    assignments: { kind: 'hasMany', target: 'projectAssignment', foreignKey: 'projectId' },
    productionRecords: { kind: 'hasMany', target: 'productionRecord', foreignKey: 'projectId' },
    inspections: { kind: 'hasMany', target: 'qualityInspection', foreignKey: 'projectId' },
    deliveries: { kind: 'hasMany', target: 'delivery', foreignKey: 'projectId' },
    invoices: { kind: 'hasMany', target: 'invoice', foreignKey: 'projectId' },
    payments: { kind: 'hasMany', target: 'payment', foreignKey: 'projectId' },
    expenses: { kind: 'hasMany', target: 'expense', foreignKey: 'projectId' },
    tasks: { kind: 'hasMany', target: 'task', foreignKey: 'projectId' },
    conversations: { kind: 'hasMany', target: 'conversation', foreignKey: 'projectId' },
    emailLogs: { kind: 'hasMany', target: 'emailLog', foreignKey: 'projectId' },
  },
  projectAssignment: {
    project: { kind: 'belongsTo', target: 'project', foreignKey: 'projectId' },
    employee: { kind: 'belongsTo', target: 'employee', foreignKey: 'employeeId' },
  },
  productionRecord: {
    project: { kind: 'belongsTo', target: 'project', foreignKey: 'projectId' },
    assignedEmployee: { kind: 'belongsTo', target: 'employee', foreignKey: 'assignedEmployeeId' },
    inspections: { kind: 'hasMany', target: 'qualityInspection', foreignKey: 'productionRecordId' },
  },
  qualityInspection: {
    project: { kind: 'belongsTo', target: 'project', foreignKey: 'projectId' },
    productionRecord: { kind: 'belongsTo', target: 'productionRecord', foreignKey: 'productionRecordId' },
    inspector: { kind: 'belongsTo', target: 'employee', foreignKey: 'inspectorId' },
  },
  delivery: {
    project: { kind: 'belongsTo', target: 'project', foreignKey: 'projectId' },
    client: { kind: 'belongsTo', target: 'client', foreignKey: 'clientId' },
    assignedPersonnel: { kind: 'belongsTo', target: 'employee', foreignKey: 'assignedPersonnelId' },
    emailLogs: { kind: 'hasMany', target: 'emailLog', foreignKey: 'deliveryId' },
  },
  invoice: {
    client: { kind: 'belongsTo', target: 'client', foreignKey: 'clientId' },
    project: { kind: 'belongsTo', target: 'project', foreignKey: 'projectId' },
    items: { kind: 'hasMany', target: 'invoiceItem', foreignKey: 'invoiceId' },
    payments: { kind: 'hasMany', target: 'payment', foreignKey: 'invoiceId' },
    paymentAllocations: { kind: 'hasMany', target: 'paymentAllocation', foreignKey: 'invoiceId' },
    emailLogs: { kind: 'hasMany', target: 'emailLog', foreignKey: 'invoiceId' },
  },
  invoiceItem: {
    invoice: { kind: 'belongsTo', target: 'invoice', foreignKey: 'invoiceId' },
  },
  payment: {
    client: { kind: 'belongsTo', target: 'client', foreignKey: 'clientId' },
    invoice: { kind: 'belongsTo', target: 'invoice', foreignKey: 'invoiceId' },
    project: { kind: 'belongsTo', target: 'project', foreignKey: 'projectId' },
    allocations: { kind: 'hasMany', target: 'paymentAllocation', foreignKey: 'paymentId' },
  },
  paymentAllocation: {
    payment: { kind: 'belongsTo', target: 'payment', foreignKey: 'paymentId' },
    invoice: { kind: 'belongsTo', target: 'invoice', foreignKey: 'invoiceId' },
  },
  expense: {
    project: { kind: 'belongsTo', target: 'project', foreignKey: 'projectId' },
    approvedBy: { kind: 'belongsTo', target: 'user', foreignKey: 'approvedById' },
  },
  payrollRecord: {
    employee: { kind: 'belongsTo', target: 'employee', foreignKey: 'employeeId' },
  },
  retainer: {
    client: { kind: 'belongsTo', target: 'client', foreignKey: 'clientId' },
    accountManager: { kind: 'belongsTo', target: 'employee', foreignKey: 'accountManagerId' },
  },
  task: {
    project: { kind: 'belongsTo', target: 'project', foreignKey: 'projectId' },
    assignedEmployee: { kind: 'belongsTo', target: 'employee', foreignKey: 'assignedEmployeeId' },
    createdBy: { kind: 'belongsTo', target: 'user', foreignKey: 'createdById' },
    comments: { kind: 'hasMany', target: 'taskComment', foreignKey: 'taskId' },
  },
  taskComment: {
    task: { kind: 'belongsTo', target: 'task', foreignKey: 'taskId' },
    author: { kind: 'belongsTo', target: 'user', foreignKey: 'authorId' },
  },
  conversation: {
    client: { kind: 'belongsTo', target: 'client', foreignKey: 'clientId' },
    project: { kind: 'belongsTo', target: 'project', foreignKey: 'projectId' },
    messages: { kind: 'hasMany', target: 'message', foreignKey: 'conversationId' },
  },
  message: {
    conversation: { kind: 'belongsTo', target: 'conversation', foreignKey: 'conversationId' },
  },
  emailLog: {
    client: { kind: 'belongsTo', target: 'client', foreignKey: 'clientId' },
    project: { kind: 'belongsTo', target: 'project', foreignKey: 'projectId' },
    invoice: { kind: 'belongsTo', target: 'invoice', foreignKey: 'invoiceId' },
    delivery: { kind: 'belongsTo', target: 'delivery', foreignKey: 'deliveryId' },
  },
  activityLog: {
    user: { kind: 'belongsTo', target: 'user', foreignKey: 'userId' },
  },
  session: {
    user: { kind: 'belongsTo', target: 'user', foreignKey: 'userId' },
  },
  userInvitation: {
    department: { kind: 'belongsTo', target: 'department', foreignKey: 'departmentId' },
    invitedBy: { kind: 'belongsTo', target: 'user', foreignKey: 'invitedById' },
  },
  passwordResetToken: {
    user: { kind: 'belongsTo', target: 'user', foreignKey: 'userId' },
  },
  permissionAuditLog: {
    actor: { kind: 'belongsTo', target: 'user', foreignKey: 'actorId' },
    targetUser: { kind: 'belongsTo', target: 'user', foreignKey: 'targetUserId' },
  },
};

type TablesMap = Record<ModelName, RecordRow[]>;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

function reviveDates(value: any): any {
  if (typeof value === 'string' && ISO_DATE_RE.test(value)) {
    return new Date(value);
  }
  if (Array.isArray(value)) {
    return value.map(reviveDates);
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: RecordRow = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = reviveDates(v);
    }
    return out;
  }
  return value;
}

function cloneTables(tables: TablesMap): TablesMap {
  return reviveDates(JSON.parse(JSON.stringify(tables)));
}

function toComparable(val: any): any {
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'string' && ISO_DATE_RE.test(val)) return new Date(val).getTime();
  return val;
}

function createInitialSeedTables(): TablesMap {
  const tables = Object.fromEntries(MODEL_NAMES.map((m) => [m, []])) as unknown as TablesMap;
  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
  const daysFromNow = (d: number) => new Date(now.getTime() + d * 86_400_000);

  // Showcase credential meets StrongPasswordSchema: Apex@2026!
  const showcaseHash = bcrypt.hashSync('Apex@2026!', 10);

  // 1. System Settings
  tables.systemSetting.push(
    { id: '00000000-0000-4000-9000-000000000001', key: 'companyName', value: 'Apex Precision Engineering Ltd.', description: 'Operating Manufacturing Entity Name', updatedAt: now },
    { id: '00000000-0000-4000-9000-000000000002', key: 'gstin', value: '27AAACA1234A1Z5', description: 'Corporate GSTIN', updatedAt: now },
    { id: '00000000-0000-4000-9000-000000000003', key: 'baseCurrency', value: 'INR (₹)', description: 'Base Currency', updatedAt: now },
    { id: '00000000-0000-4000-9000-000000000004', key: 'defaultTaxRate', value: '18', description: 'Standard GST Rate (%)', updatedAt: now }
  );

  // 2. Departments
  const depts = [
    { id: '00000000-0000-4000-8100-000000000001', name: 'Executive Management', description: 'Corporate strategy and plant governance' },
    { id: '00000000-0000-4000-8100-000000000002', name: 'Production & Manufacturing', description: '5-Axis CNC machining, fabrication and assembly' },
    { id: '00000000-0000-4000-8100-000000000003', name: 'Quality Assurance & Control', description: 'CMM metrology, NDT flaw testing and inspection' },
    { id: '00000000-0000-4000-8100-000000000004', name: 'Supply Chain & Logistics', description: 'Consignment packing, fleet dispatch and POD tracking' },
    { id: '00000000-0000-4000-8100-000000000005', name: 'Finance & Accounts', description: 'GST invoicing, receivables, TDS reconciliation and payroll' },
    { id: '00000000-0000-4000-8100-000000000006', name: 'Sales & Client Relations', description: 'Lead acquisition, enterprise accounts and retainers' },
    { id: '00000000-0000-4000-8100-000000000007', name: 'Engineering & Design', description: 'CAD/CAM toolpath engineering and process planning' },
  ];
  for (const d of depts) {
    tables.department.push({ ...d, createdAt: daysAgo(120), updatedAt: now });
  }

  // 3. Employees & 7 Role Users (deterministic UUIDs so JWTs resolve across serverless instances)
  const staff = [
    { idx: 1, code: 'EMP-001', name: 'Rajesh Sharma', email: 'admin@apexprecision.com', phone: '+91 98200 11001', deptId: depts[0].id, designation: 'Managing Director & Super Admin', salary: '250000.00', role: 'SUPER_ADMIN' },
    { idx: 2, code: 'EMP-002', name: 'Pooja Iyer', email: 'mgmt@apexprecision.com', phone: '+91 98200 11002', deptId: depts[0].id, designation: 'Chief Operating Officer', salary: '200000.00', role: 'MANAGEMENT' },
    { idx: 3, code: 'EMP-003', name: 'Sunil Deshmukh', email: 'finance@apexprecision.com', phone: '+91 98200 11003', deptId: depts[4].id, designation: 'Head of Finance & Accounts', salary: '150000.00', role: 'FINANCE_MANAGER' },
    { idx: 4, code: 'EMP-004', name: 'Vikram Mehta', email: 'pm@apexprecision.com', phone: '+91 98200 11004', deptId: depts[6].id, designation: 'Senior Project Manager', salary: '130000.00', role: 'PROJECT_MANAGER' },
    { idx: 5, code: 'EMP-005', name: 'Ananya Roy', email: 'sales@apexprecision.com', phone: '+91 98200 11005', deptId: depts[5].id, designation: 'Senior Client Relations Lead', salary: '110000.00', role: 'SALES_MANAGER' },
    { idx: 6, code: 'EMP-006', name: 'Manoj Kumar', email: 'ops@apexprecision.com', phone: '+91 98200 11006', deptId: depts[1].id, designation: 'Shop Floor Plant Supervisor', salary: '85000.00', role: 'OPERATIONS_STAFF' },
    { idx: 7, code: 'EMP-007', name: 'Kavita Patel', email: 'employee@apexprecision.com', phone: '+91 98200 11007', deptId: depts[2].id, designation: 'Quality Metrology Specialist', salary: '70000.00', role: 'EMPLOYEE' },
  ];

  for (const s of staff) {
    const empId = `00000000-0000-4000-8200-00000000000${s.idx}`;
    const userId = `00000000-0000-4000-8000-00000000000${s.idx}`;
    tables.employee.push({
      id: empId,
      employeeCode: s.code,
      name: s.name,
      email: s.email,
      phone: s.phone,
      departmentId: s.deptId,
      designation: s.designation,
      managerId: s.idx === 1 ? null : '00000000-0000-4000-8200-000000000001',
      joiningDate: daysAgo(365),
      status: 'ACTIVE',
      basicSalary: s.salary,
      createdAt: daysAgo(365),
      updatedAt: now,
    });
    tables.user.push({
      ...MODEL_DEFAULTS.user!(),
      id: userId,
      email: s.email,
      passwordHash: showcaseHash,
      fullName: s.name,
      role: s.role,
      employeeId: empId,
      facilityCode: 'PLANT-01',
      businessUnit: 'PRECISION-CNC',
      createdAt: daysAgo(365),
      updatedAt: now,
    });
  }

  // 4. Clients & Contacts
  const client1Id = '00000000-0000-4000-8300-000000000001';
  const client2Id = '00000000-0000-4000-8300-000000000002';
  tables.client.push(
    {
      id: client1Id,
      clientCode: 'CLI-1001',
      companyName: 'Bharat Heavy Dynamics Ltd.',
      contactPerson: 'Arvind Saxena',
      email: 'arvind.saxena@bharatheavy.example.com',
      phone: '+91 22 4980 7700',
      address: 'MIDC Industrial Corridor, Chakan, Pune, Maharashtra - 410501',
      gstin: '27AAACB4421N1Z9',
      industry: 'Aerospace & Defense',
      accountManagerId: '00000000-0000-4000-8200-000000000005',
      status: 'ACTIVE',
      isArchived: false,
      archivedAt: null,
      createdAt: daysAgo(90),
      updatedAt: now,
    },
    {
      id: client2Id,
      clientCode: 'CLI-1002',
      companyName: 'Kaveri Propulsion Systems Pvt. Ltd.',
      contactPerson: 'Meera Krishnan',
      email: 'meera.k@kaveripropulsion.example.com',
      phone: '+91 80 6721 9000',
      address: 'Peenya Industrial Area Phase III, Bengaluru, Karnataka - 560058',
      gstin: '29AAACK8812F1Z4',
      industry: 'Turbomachinery & Energy',
      accountManagerId: '00000000-0000-4000-8200-000000000005',
      status: 'ACTIVE',
      isArchived: false,
      archivedAt: null,
      createdAt: daysAgo(75),
      updatedAt: now,
    }
  );
  tables.clientContact.push({
    id: '00000000-0000-4000-8310-000000000001',
    clientId: client1Id,
    name: 'Arvind Saxena',
    email: 'arvind.saxena@bharatheavy.example.com',
    phone: '+91 22 4980 7700',
    designation: 'VP Procurement',
    isPrimary: true,
    createdAt: daysAgo(90),
  });

  // 5. Leads
  tables.lead.push(
    {
      id: '00000000-0000-4000-8400-000000000001',
      leadCode: 'LEAD-2026-0001',
      companyName: 'Vajra Robotics & Automation Ltd.',
      contactPerson: 'Rohan Malhotra',
      email: 'rohan@vajrarobotics.example.com',
      phone: '+91 98112 45670',
      address: 'Sector 62, Noida, UP',
      industry: 'Industrial Robotics',
      productRequirement: 'Harmonic Drive Flexspline Housings (17-4PH Stainless)',
      expectedQty: 1200,
      estimatedValue: '3600000.00',
      leadSource: 'IMTEX Exhibition',
      assignedEmployeeId: '00000000-0000-4000-8200-000000000005',
      followUpDate: daysFromNow(3),
      notes: 'Requested CMM capability report & NADCAP surface finish tolerances.',
      status: 'QUALIFIED',
      convertedClientId: null,
      createdAt: daysAgo(10),
      updatedAt: now,
    },
    {
      id: '00000000-0000-4000-8400-000000000002',
      leadCode: 'LEAD-2026-0002',
      companyName: 'Trident Marine Valves Corp.',
      contactPerson: 'Capt. Devendra Nair',
      email: 'dnair@tridentvalves.example.com',
      phone: '+91 98450 33120',
      address: 'Cochin Shipyard Zone, Kochi',
      industry: 'Marine Engineering',
      productRequirement: 'Duplex 2205 High-Pressure Valve Bodies',
      expectedQty: 400,
      estimatedValue: '1920000.00',
      leadSource: 'Direct RFQ',
      assignedEmployeeId: '00000000-0000-4000-8200-000000000005',
      followUpDate: daysFromNow(5),
      notes: 'Commercial quotation submitted with 4-week lead time.',
      status: 'PROPOSAL_SENT',
      convertedClientId: null,
      createdAt: daysAgo(5),
      updatedAt: now,
    }
  );

  // 6. Projects
  const proj1Id = '00000000-0000-4000-8500-000000000001';
  const proj2Id = '00000000-0000-4000-8500-000000000002';
  tables.project.push(
    {
      id: proj1Id,
      projectCode: 'PRJ-2026-001',
      clientId: client1Id,
      name: 'AeroGrade SS-316 Turbo Impeller Batch Order',
      productName: 'AeroGrade SS-316 5-Axis Turbo Impeller',
      productDescription: 'Dynamic-balanced 5-axis CNC machined turbocharger impeller',
      specifications: 'Tolerance ±0.008mm, Ra 0.4µm, 100% Ultrasonic & CMM inspection',
      orderedQty: 5000,
      uom: 'PCS',
      unitSellingPrice: '1200.00',
      estimatedValue: '6000000.00',
      projectManagerId: '00000000-0000-4000-8200-000000000004',
      startDate: daysAgo(30),
      expectedCompletionDate: daysFromNow(18),
      actualCompletionDate: null,
      priority: 'HIGH',
      status: 'PARTIALLY_DELIVERED',
      notes: 'Lot 1 (1,000 units) delivered; Lot 2 ready on dispatch dock.',
      isArchived: false,
      createdAt: daysAgo(30),
      updatedAt: now,
    },
    {
      id: proj2Id,
      projectCode: 'PRJ-2026-002',
      clientId: client2Id,
      name: 'Inconel-718 Turbine Stator Ring Contract',
      productName: 'Inconel-718 Stator Ring Assembly',
      productDescription: 'Heat-resistant superalloy stator ring for gas turbine stage 2',
      specifications: 'AMS 5662 Inconel-718, EDM cooling slots, FPI Level-3 certified',
      orderedQty: 800,
      uom: 'PCS',
      unitSellingPrice: '4500.00',
      estimatedValue: '3600000.00',
      projectManagerId: '00000000-0000-4000-8200-000000000004',
      startDate: daysAgo(15),
      expectedCompletionDate: daysFromNow(25),
      actualCompletionDate: null,
      priority: 'URGENT',
      status: 'READY_FOR_DELIVERY',
      notes: 'First 450 units machined and passed metrology.',
      isArchived: false,
      createdAt: daysAgo(15),
      updatedAt: now,
    }
  );

  // 7. Production Records
  const prod1Id = '00000000-0000-4000-8600-000000000001';
  const prod2Id = '00000000-0000-4000-8600-000000000002';
  tables.productionRecord.push(
    {
      id: prod1Id,
      batchNumber: 'PRD-BATCH-0001',
      projectId: proj1Id,
      product: 'AeroGrade SS-316 5-Axis Turbo Impeller',
      plannedQty: 3200,
      producedQty: 3200,
      productionDate: daysAgo(18),
      shift: 'Shift A (06:00 - 14:00)',
      machineLine: 'DMG MORI DMU-50 5-Axis Line 1',
      assignedEmployeeId: '00000000-0000-4000-8200-000000000006',
      materialCost: '1280000.00',
      labourCost: '320000.00',
      otherCost: '95000.00',
      notes: 'Zero spindle downtime; tool wear within nominal envelope.',
      createdAt: daysAgo(18),
      updatedAt: daysAgo(18),
    },
    {
      id: prod2Id,
      batchNumber: 'PRD-BATCH-0002',
      projectId: proj2Id,
      product: 'Inconel-718 Stator Ring Assembly',
      plannedQty: 500,
      producedQty: 480,
      productionDate: daysAgo(8),
      shift: 'Shift B (14:00 - 22:00)',
      machineLine: 'Mazak Integrex i-300S Cell 2',
      assignedEmployeeId: '00000000-0000-4000-8200-000000000006',
      materialCost: '890000.00',
      labourCost: '210000.00',
      otherCost: '64000.00',
      notes: 'Ceramic insert feed optimization completed.',
      createdAt: daysAgo(8),
      updatedAt: daysAgo(8),
    }
  );

  // 8. Quality Inspections (strictly reconciled: Inspected = Approved + Rejected + Rework)
  tables.qualityInspection.push(
    {
      id: '00000000-0000-4000-8700-000000000001',
      inspectionNumber: 'QC-2026-0001',
      projectId: proj1Id,
      productionRecordId: prod1Id,
      inspectedQty: 3200,
      approvedQty: 3050,
      rejectedQty: 90,
      reworkQty: 60,
      inspectionDate: daysAgo(15),
      inspectorId: '00000000-0000-4000-8200-000000000007',
      defectCategory: 'Blade Tip Burr / Minor Deburr Rework',
      notes: 'Zeiss Contura CMM report certified for 3,050 approved units.',
      status: 'CONDITIONALLY_APPROVED',
      createdAt: daysAgo(15),
      updatedAt: daysAgo(15),
    },
    {
      id: '00000000-0000-4000-8700-000000000002',
      inspectionNumber: 'QC-2026-0002',
      projectId: proj2Id,
      productionRecordId: prod2Id,
      inspectedQty: 450,
      approvedQty: 440,
      rejectedQty: 5,
      reworkQty: 5,
      inspectionDate: daysAgo(6),
      inspectorId: '00000000-0000-4000-8200-000000000007',
      defectCategory: 'Surface Finish Ra Variance',
      notes: 'FPI Level-3 passed for 440 stator rings.',
      status: 'PASSED',
      createdAt: daysAgo(6),
      updatedAt: daysAgo(6),
    }
  );

  // 9. Deliveries
  const del1Id = '00000000-0000-4000-8800-000000000001';
  tables.delivery.push(
    {
      id: del1Id,
      deliveryNumber: 'DEL-2026-0001',
      projectId: proj1Id,
      clientId: client1Id,
      product: 'AeroGrade SS-316 5-Axis Turbo Impeller',
      deliveryQty: 1000,
      deliveryAddress: 'Bharat Heavy Dynamics Receiving Dock 3, Chakan, Pune',
      dispatchDate: daysAgo(12),
      expectedArrivalDate: daysAgo(10),
      actualDeliveryDate: daysAgo(10),
      transportReference: 'LR-BLUEDART-88219',
      vehicleDetails: 'MH-14-GP-4321 (GPS Sealed Container)',
      assignedPersonnelId: '00000000-0000-4000-8200-000000000006',
      status: 'DELIVERED',
      proofOfDeliveryUrl: 'https://pod.apexprecision.internal/DEL-2026-0001.pdf',
      notes: 'Signed POD & CMM batch certificate acknowledged.',
      createdAt: daysAgo(12),
      updatedAt: daysAgo(10),
    },
    {
      id: '00000000-0000-4000-8800-000000000002',
      deliveryNumber: 'DEL-2026-0002',
      projectId: proj2Id,
      clientId: client2Id,
      product: 'Inconel-718 Stator Ring Assembly',
      deliveryQty: 200,
      deliveryAddress: 'Kaveri Propulsion Assembly Bay 2, Peenya, Bengaluru',
      dispatchDate: daysAgo(1),
      expectedArrivalDate: daysFromNow(1),
      actualDeliveryDate: null,
      transportReference: 'LR-SAFEEXPRESS-55104',
      vehicleDetails: 'KA-01-MN-9087',
      assignedPersonnelId: '00000000-0000-4000-8200-000000000006',
      status: 'IN_TRANSIT',
      proofOfDeliveryUrl: null,
      notes: 'VCI anti-corrosion vacuum packaging applied.',
      createdAt: daysAgo(1),
      updatedAt: now,
    }
  );

  // 10. Invoices & Items (1000 * 1200 = 1,200,000 + 18% GST 216,000 = 1,416,000; 200 * 4500 = 900,000 + 18% GST 162,000 = 1,062,000)
  const inv1Id = '00000000-0000-4000-8900-000000000001';
  const inv2Id = '00000000-0000-4000-8900-000000000002';
  tables.invoice.push(
    {
      id: inv1Id,
      invoiceNumber: 'INV-2026-0001',
      clientId: client1Id,
      projectId: proj1Id,
      invoiceDate: daysAgo(10),
      dueDate: daysFromNow(20),
      subtotal: '1200000.00',
      discount: '0.00',
      taxRate: '18.00',
      taxAmount: '216000.00',
      totalAmount: '1416000.00',
      amountReceived: '800000.00',
      outstandingBalance: '616000.00',
      paymentTerms: 'Net 30 Days',
      status: 'PARTIALLY_PAID',
      notes: 'Tax Invoice for Consignment Lot 1 (DEL-2026-0001)',
      createdAt: daysAgo(10),
      updatedAt: daysAgo(7),
    },
    {
      id: inv2Id,
      invoiceNumber: 'INV-2026-0002',
      clientId: client2Id,
      projectId: proj2Id,
      invoiceDate: daysAgo(1),
      dueDate: daysFromNow(29),
      subtotal: '900000.00',
      discount: '0.00',
      taxRate: '18.00',
      taxAmount: '162000.00',
      totalAmount: '1062000.00',
      amountReceived: '0.00',
      outstandingBalance: '1062000.00',
      paymentTerms: 'Net 30 Days',
      status: 'ISSUED',
      notes: 'Tax Invoice for Stator Ring Lot 1 (200 PCS)',
      createdAt: daysAgo(1),
      updatedAt: daysAgo(1),
    }
  );
  tables.invoiceItem.push(
    {
      id: '00000000-0000-4000-8910-000000000001',
      invoiceId: inv1Id,
      description: 'AeroGrade SS-316 5-Axis Turbo Impeller (Lot 1 — 1,000 PCS)',
      quantity: 1000,
      unitPrice: '1200.00',
      lineTotal: '1200000.00',
      createdAt: daysAgo(10),
    },
    {
      id: '00000000-0000-4000-8910-000000000002',
      invoiceId: inv2Id,
      description: 'Inconel-718 Stator Ring Assembly (Lot 1 — 200 PCS)',
      quantity: 200,
      unitPrice: '4500.00',
      lineTotal: '900000.00',
      createdAt: daysAgo(1),
    }
  );

  // 11. Payments & Allocations
  const pay1Id = '00000000-0000-4000-8920-000000000001';
  tables.payment.push({
    ...MODEL_DEFAULTS.payment!(),
    id: pay1Id,
    paymentNumber: 'PAY-2026-0001',
    clientId: client1Id,
    invoiceId: inv1Id,
    projectId: proj1Id,
    paymentDate: daysAgo(7),
    paymentType: 'INVOICE_PAYMENT',
    amount: '800000.00',
    tdsAmount: '16000.00',
    bankCharges: '0.00',
    lateFee: '0.00',
    earlyDiscount: '0.00',
    netCashReceived: '784000.00',
    paymentMethod: 'BANK_TRANSFER',
    transactionReference: 'NEFT-HDFC-202699182',
    bankName: 'HDFC Corporate Treasury',
    status: 'COMPLETED',
    notes: 'First tranche settlement against INV-2026-0001 (2% TDS u/s 194C)',
    idempotencyKey: 'SEED-IDEMP-0001',
    createdAt: daysAgo(7),
  });
  tables.paymentAllocation.push({
    id: '00000000-0000-4000-8930-000000000001',
    paymentId: pay1Id,
    invoiceId: inv1Id,
    amount: '800000.00',
    createdAt: daysAgo(7),
  });

  // 12. Expenses
  tables.expense.push(
    {
      id: '00000000-0000-4000-8940-000000000001',
      expenseNumber: 'EXP-2026-0001',
      title: 'SS-316L Aerospace Forged Billet Stock (6.5 MT)',
      vendor: 'Jindal Specialty Alloys Ltd.',
      date: daysAgo(25),
      category: 'RAW_MATERIALS',
      amount: '920000.00',
      paymentMethod: 'BANK_TRANSFER',
      reference: 'PO-JSA-4412',
      projectId: proj1Id,
      recordedById: '00000000-0000-4000-8000-000000000004',
      approvalStatus: 'APPROVED',
      approvedById: '00000000-0000-4000-8000-000000000001',
      notes: 'Mill test certificate EN 10204 3.1 verified.',
      createdAt: daysAgo(25),
      updatedAt: daysAgo(24),
    },
    {
      id: '00000000-0000-4000-8940-000000000002',
      expenseNumber: 'EXP-2026-0002',
      title: 'Sandvik Coromant Solid Carbide 5-Axis Endmills',
      vendor: 'Sandvik Tooling India',
      date: daysAgo(14),
      category: 'MANUFACTURING',
      amount: '145000.00',
      paymentMethod: 'BANK_TRANSFER',
      reference: 'INV-SND-8810',
      projectId: proj2Id,
      recordedById: '00000000-0000-4000-8000-000000000006',
      approvalStatus: 'APPROVED',
      approvedById: '00000000-0000-4000-8000-000000000003',
      notes: 'High-feed tooling pack for Inconel-718 machining.',
      createdAt: daysAgo(14),
      updatedAt: daysAgo(13),
    }
  );

  // 13. Payroll & Retainers
  tables.payrollRecord.push({
    id: '00000000-0000-4000-8950-000000000001',
    payrollNumber: 'PAYROLL-2026-11-001',
    employeeId: '00000000-0000-4000-8200-000000000006',
    payrollPeriod: '2026-11',
    basicSalary: '85000.00',
    allowances: '12000.00',
    bonus: '5000.00',
    overtime: '4500.00',
    deductions: '6500.00',
    netSalary: '100000.00',
    paymentDate: daysAgo(9),
    paymentMethod: 'BANK_TRANSFER',
    status: 'PAID',
    remarks: 'November shift supervision & overtime disbursed',
    createdAt: daysAgo(10),
    updatedAt: daysAgo(9),
  });

  tables.retainer.push({
    id: '00000000-0000-4000-8960-000000000001',
    retainerCode: 'RET-2026-001',
    clientId: client1Id,
    scope: 'Dedicated 5-Axis CNC Cell Reservation & Metrology SLA',
    contractValue: '2400000.00',
    recurringFee: '200000.00',
    billingFrequency: 'MONTHLY',
    startDate: daysAgo(60),
    renewalDate: daysFromNow(305),
    endDate: null,
    accountManagerId: '00000000-0000-4000-8200-000000000005',
    estimatedDeliveryCosts: '1150000.00',
    status: 'ACTIVE',
    notes: 'Priority spindle capacity guarantee.',
    createdAt: daysAgo(60),
    updatedAt: now,
  });

  // 14. Tasks, Conversations, Email Logs & Activity Logs
  tables.task.push(
    {
      id: '00000000-0000-4000-8970-000000000001',
      taskCode: 'TSK-0001',
      title: 'Optimize 5-Axis trochoidal CAM toolpath for Lot 2 impellers',
      description: 'Reduce cycle time by 8% while preserving blade root fillet tolerance.',
      projectId: proj1Id,
      assignedEmployeeId: '00000000-0000-4000-8200-000000000004',
      priority: 'HIGH',
      startDate: daysAgo(4),
      deadline: daysFromNow(3),
      status: 'IN_PROGRESS',
      progress: 70,
      createdById: '00000000-0000-4000-8000-000000000001',
      createdAt: daysAgo(4),
      updatedAt: now,
    },
    {
      id: '00000000-0000-4000-8970-000000000002',
      taskCode: 'TSK-0002',
      title: 'Quarterly ISO 17025 Zeiss CMM probe calibration check',
      description: 'Complete master ring gauge verification prior to Stator Lot 2.',
      projectId: proj2Id,
      assignedEmployeeId: '00000000-0000-4000-8200-000000000007',
      priority: 'MEDIUM',
      startDate: daysAgo(2),
      deadline: daysFromNow(5),
      status: 'TODO',
      progress: 25,
      createdById: '00000000-0000-4000-8000-000000000002',
      createdAt: daysAgo(2),
      updatedAt: now,
    }
  );

  const conv1Id = '00000000-0000-4000-8980-000000000001';
  tables.conversation.push({
    id: conv1Id,
    title: 'Lot 1 Delivery POD & Metrology Dossier',
    category: 'CLIENT',
    clientId: client1Id,
    projectId: proj1Id,
    createdAt: daysAgo(11),
    updatedAt: daysAgo(7),
  });
  tables.message.push(
    {
      id: '00000000-0000-4000-8985-000000000001',
      conversationId: conv1Id,
      senderId: '00000000-0000-4000-8000-000000000005',
      senderName: 'Ananya Roy (SALES_MANAGER)',
      content: 'Consignment DEL-2026-0001 (1,000 impellers) delivered with Zeiss CMM dimensional certificate.',
      isInternal: false,
      isRead: true,
      createdAt: daysAgo(10),
    },
    {
      id: '00000000-0000-4000-8985-000000000002',
      conversationId: conv1Id,
      senderId: '00000000-0000-4000-8000-000000000003',
      senderName: 'Sunil Deshmukh (FINANCE_MANAGER)',
      content: 'NEFT tranche of ₹8,00,000 reconciled against INV-2026-0001.',
      isInternal: true,
      isRead: true,
      createdAt: daysAgo(7),
    }
  );

  tables.emailLog.push({
    id: '00000000-0000-4000-8990-000000000001',
    recipient: 'arvind.saxena@bharatheavy.example.com',
    sender: 'notifications@apexprecision.internal',
    subject: 'Consignment Dispatch Advice: DEL-2026-0001',
    messagePreview: '1,000 units of AeroGrade SS-316 5-Axis Turbo Impeller dispatched via MH-14-GP-4321.',
    clientId: client1Id,
    projectId: proj1Id,
    invoiceId: inv1Id,
    deliveryId: del1Id,
    category: 'DELIVERY_DISPATCH',
    status: 'SIMULATED',
    providerResponse: 'SIMULATED: Dispatch advice logged in embedded showcase store.',
    createdAt: daysAgo(12),
  });

  tables.activityLog.push(
    {
      id: '00000000-0000-4000-8995-000000000001',
      userId: '00000000-0000-4000-8000-000000000006',
      userName: 'Manoj Kumar',
      action: 'RECORD_PRODUCTION',
      entity: 'ProductionRecord',
      entityId: prod1Id,
      details: 'Logged batch PRD-BATCH-0001: 3,200 units on DMG MORI DMU-50 5-Axis Line 1',
      ipAddress: '10.0.1.14',
      createdAt: daysAgo(18),
    },
    {
      id: '00000000-0000-4000-8995-000000000002',
      userId: '00000000-0000-4000-8000-000000000007',
      userName: 'Kavita Patel',
      action: 'RECORD_QUALITY_INSPECTION',
      entity: 'QualityInspection',
      entityId: '00000000-0000-4000-8700-000000000001',
      details: 'QC-2026-0001 reconciled: 3,050 Approved + 90 Rejected + 60 Rework = 3,200 Inspected',
      ipAddress: '10.0.1.22',
      createdAt: daysAgo(15),
    },
    {
      id: '00000000-0000-4000-8995-000000000003',
      userId: '00000000-0000-4000-8000-000000000003',
      userName: 'Sunil Deshmukh',
      action: 'RECORD_PAYMENT',
      entity: 'Payment',
      entityId: pay1Id,
      details: 'Recorded NEFT payment PAY-2026-0001 of INR 800000.00 against INV-2026-0001',
      ipAddress: '10.0.1.08',
      createdAt: daysAgo(7),
    }
  );

  return tables;
}

export function createEmbeddedPrismaClient(persistFilePath?: string) {
  const storageFile =
    persistFilePath ??
    path.join(
      os.tmpdir(),
      process.env.NODE_ENV === 'test'
        ? `apex-precision-erp-test-${process.pid}.json`
        : 'apex-precision-erp-showcase.json'
    );

  let tables: TablesMap;

  if (process.env.NODE_ENV !== 'test' && fs.existsSync(storageFile)) {
    try {
      const loaded = JSON.parse(fs.readFileSync(storageFile, 'utf8'));
      tables = reviveDates(loaded);
      for (const m of MODEL_NAMES) {
        if (!Array.isArray(tables[m])) tables[m] = [];
      }
    } catch {
      tables = createInitialSeedTables();
    }
  } else {
    tables = createInitialSeedTables();
  }

  let inTransaction = false;

  function persist() {
    if (inTransaction || process.env.NODE_ENV === 'test') return;
    try {
      fs.writeFileSync(storageFile, JSON.stringify(tables), 'utf8');
    } catch {
      // Ignore read-only filesystem edge cases; in-memory state stays intact
    }
  }

  function matchesWhere(model: ModelName, row: RecordRow, where?: RecordRow): boolean {
    if (!where) return true;

    for (const [key, cond] of Object.entries(where)) {
      if (cond === undefined) continue;

      if (key === 'OR' && Array.isArray(cond)) {
        if (!cond.some((sub) => matchesWhere(model, row, sub))) return false;
        continue;
      }

      if (key === 'AND' && Array.isArray(cond)) {
        if (!cond.every((sub) => matchesWhere(model, row, sub))) return false;
        continue;
      }

      // Composite unique lookup e.g. employeeId_payrollPeriod: { employeeId, payrollPeriod }
      if (
        cond &&
        typeof cond === 'object' &&
        !(cond instanceof Date) &&
        key.includes('_') &&
        !(key in row)
      ) {
        const subEntries = Object.entries(cond);
        if (subEntries.length >= 2 && subEntries.every(([k]) => k in row)) {
          if (!subEntries.every(([k, v]) => row[k] === v)) return false;
          continue;
        }
      }

      // Relation filter e.g. client: { companyName: { contains: ... } }
      const rel = RELATIONS[model]?.[key];
      if (rel && cond && typeof cond === 'object' && !(cond instanceof Date)) {
        if (rel.kind === 'belongsTo') {
          const targetRow = tables[rel.target as ModelName].find(
            (r) => r.id === row[rel.foreignKey]
          );
          if (!targetRow || !matchesWhere(rel.target as ModelName, targetRow, cond)) {
            return false;
          }
          continue;
        }
      }

      const val = row[key];

      if (cond === null || typeof cond !== 'object' || cond instanceof Date) {
        if (toComparable(val) !== toComparable(cond)) return false;
        continue;
      }

      if ('contains' in cond) {
        const needle = String(cond.contains);
        const hay = val == null ? '' : String(val);
        if (cond.mode === 'insensitive') {
          if (!hay.toLowerCase().includes(needle.toLowerCase())) return false;
        } else if (!hay.includes(needle)) {
          return false;
        }
      }

      if ('in' in cond && Array.isArray(cond.in)) {
        if (!cond.in.includes(val)) return false;
      }

      if ('not' in cond) {
        if (toComparable(val) === toComparable(cond.not)) return false;
      }

      if ('gt' in cond) {
        if (!(toComparable(val) > toComparable(cond.gt))) return false;
      }

      if ('gte' in cond) {
        if (!(toComparable(val) >= toComparable(cond.gte))) return false;
      }

      if ('lt' in cond) {
        if (!(toComparable(val) < toComparable(cond.lt))) return false;
      }

      if ('lte' in cond) {
        if (!(toComparable(val) <= toComparable(cond.lte))) return false;
      }
    }

    return true;
  }

  function sortRows(model: ModelName, rows: RecordRow[], orderBy?: any): RecordRow[] {
    if (!orderBy) return rows;
    const specs = Array.isArray(orderBy) ? orderBy : [orderBy];

    return [...rows].sort((a, b) => {
      for (const spec of specs) {
        const [field, dirOrNested] = Object.entries(spec)[0] || [];
        if (!field) continue;

        let aVal: any;
        let bVal: any;
        let dir: 'asc' | 'desc' = 'asc';

        if (typeof dirOrNested === 'string') {
          dir = dirOrNested as 'asc' | 'desc';
          aVal = a[field];
          bVal = b[field];
        } else if (dirOrNested && typeof dirOrNested === 'object') {
          const rel = RELATIONS[model]?.[field];
          const [subField, subDir] = Object.entries(dirOrNested)[0] || [];
          dir = (subDir as 'asc' | 'desc') || 'asc';
          if (rel && rel.kind === 'belongsTo') {
            const aTarget = tables[rel.target as ModelName].find((r) => r.id === a[rel.foreignKey]);
            const bTarget = tables[rel.target as ModelName].find((r) => r.id === b[rel.foreignKey]);
            aVal = aTarget?.[subField];
            bVal = bTarget?.[subField];
          }
        }

        const ca = toComparable(aVal) ?? '';
        const cb = toComparable(bVal) ?? '';
        if (ca < cb) return dir === 'asc' ? -1 : 1;
        if (ca > cb) return dir === 'asc' ? 1 : -1;
      }
      return 0;
    });
  }

  function resolveRelationValue(
    model: ModelName,
    row: RecordRow,
    relName: string,
    relSpec: any
  ): any {
    const rel = RELATIONS[model]?.[relName];
    if (!rel) return undefined;

    const targetModel = rel.target as ModelName;
    const subArgs = typeof relSpec === 'object' && relSpec !== null ? relSpec : {};

    if (rel.kind === 'belongsTo') {
      const fk = row[rel.foreignKey];
      if (!fk) return null;
      const found = tables[targetModel].find((r) => r.id === fk);
      return found ? projectRow(targetModel, found, subArgs) : null;
    }

    if (rel.kind === 'hasOne') {
      const found = tables[targetModel].find((r) => r[rel.foreignKey] === row.id);
      return found ? projectRow(targetModel, found, subArgs) : null;
    }

    // hasMany
    let related = tables[targetModel].filter(
      (r) => r[rel.foreignKey] === row.id && matchesWhere(targetModel, r, subArgs.where)
    );
    related = sortRows(targetModel, related, subArgs.orderBy);
    if (typeof subArgs.take === 'number') {
      related = related.slice(0, subArgs.take);
    }
    return related.map((r) => projectRow(targetModel, r, subArgs));
  }

  function computeCounts(model: ModelName, row: RecordRow, countSpec: any): RecordRow {
    const selectMap = countSpec?.select || {};
    const counts: RecordRow = {};
    for (const [relName, spec] of Object.entries(selectMap)) {
      if (!spec) continue;
      const rel = RELATIONS[model]?.[relName];
      if (!rel) {
        counts[relName] = 0;
        continue;
      }
      const targetModel = rel.target as ModelName;
      const filterWhere = typeof spec === 'object' && (spec as any).where ? (spec as any).where : undefined;
      counts[relName] = tables[targetModel].filter(
        (r) => r[rel.foreignKey] === row.id && matchesWhere(targetModel, r, filterWhere)
      ).length;
    }
    return counts;
  }

  function projectRow(model: ModelName, row: RecordRow, args?: any): RecordRow {
    const baseClone = { ...row };

    if (args?.select) {
      const out: RecordRow = {};
      for (const [k, spec] of Object.entries(args.select)) {
        if (!spec) continue;
        if (k === '_count') {
          out._count = computeCounts(model, row, spec);
        } else if (RELATIONS[model]?.[k]) {
          out[k] = resolveRelationValue(model, row, k, spec);
        } else {
          out[k] = baseClone[k];
        }
      }
      return out;
    }

    if (args?.include) {
      for (const [k, spec] of Object.entries(args.include)) {
        if (!spec) continue;
        if (k === '_count') {
          baseClone._count = computeCounts(model, row, spec);
        } else if (RELATIONS[model]?.[k]) {
          baseClone[k] = resolveRelationValue(model, row, k, spec);
        }
      }
    }

    return baseClone;
  }

  function createRowInternal(model: ModelName, data: RecordRow, args?: any): RecordRow {
    const now = new Date();
    const defaults = MODEL_DEFAULTS[model]?.() || {};
    const scalarData: RecordRow = {};
    const nestedCreates: Array<{ rel: RelationDef; items: RecordRow[] }> = [];

    for (const [k, v] of Object.entries(data || {})) {
      if (v === undefined) continue;
      const rel = RELATIONS[model]?.[k];
      if (rel && v && typeof v === 'object' && 'create' in v && v.create !== undefined) {
        const items = Array.isArray(v.create) ? v.create : [v.create];
        nestedCreates.push({ rel, items });
      } else {
        scalarData[k] = v instanceof Date ? v : reviveDates(v);
      }
    }

    const created: RecordRow = {
      id: scalarData.id || crypto.randomUUID(),
      ...defaults,
      createdAt: scalarData.createdAt || now,
      updatedAt: scalarData.updatedAt || now,
      ...scalarData,
    };

    tables[model].push(created);

    for (const nested of nestedCreates) {
      if (nested.rel.kind === 'hasMany' || nested.rel.kind === 'hasOne') {
        for (const child of nested.items) {
          createRowInternal(nested.rel.target as ModelName, {
            ...child,
            [nested.rel.foreignKey]: created.id,
          });
        }
      }
    }

    return projectRow(model, created, args);
  }

  function buildDelegate(model: ModelName) {
    return {
      async findMany(args?: any) {
        let rows = tables[model].filter((r) => matchesWhere(model, r, args?.where));
        rows = sortRows(model, rows, args?.orderBy);
        if (typeof args?.take === 'number') {
          rows = rows.slice(0, args.take);
        }
        return rows.map((r) => projectRow(model, r, args));
      },

      async findFirst(args?: any) {
        let rows = tables[model].filter((r) => matchesWhere(model, r, args?.where));
        rows = sortRows(model, rows, args?.orderBy);
        const first = rows[0];
        return first ? projectRow(model, first, args) : null;
      },

      async findUnique(args: any) {
        const found = tables[model].find((r) => matchesWhere(model, r, args?.where));
        return found ? projectRow(model, found, args) : null;
      },

      async count(args?: any) {
        return tables[model].filter((r) => matchesWhere(model, r, args?.where)).length;
      },

      async create(args: any) {
        const res = createRowInternal(model, args?.data || {}, args);
        persist();
        return res;
      },

      async update(args: any) {
        const idx = tables[model].findIndex((r) => matchesWhere(model, r, args?.where));
        if (idx === -1) {
          throw new Error(`Record to update not found in ${model}`);
        }
        const existing = tables[model][idx];
        const patch: RecordRow = {};
        for (const [k, v] of Object.entries(args?.data || {})) {
          if (v !== undefined) {
            patch[k] = v instanceof Date ? v : reviveDates(v);
          }
        }
        const updated = {
          ...existing,
          ...patch,
          updatedAt: new Date(),
        };
        tables[model][idx] = updated;
        persist();
        return projectRow(model, updated, args);
      },

      async updateMany(args: any) {
        let count = 0;
        const patch: RecordRow = {};
        for (const [k, v] of Object.entries(args?.data || {})) {
          if (v !== undefined) {
            patch[k] = v instanceof Date ? v : reviveDates(v);
          }
        }
        tables[model] = tables[model].map((row) => {
          if (matchesWhere(model, row, args?.where)) {
            count += 1;
            return { ...row, ...patch, updatedAt: new Date() };
          }
          return row;
        });
        if (count > 0) persist();
        return { count };
      },

      async upsert(args: any) {
        const idx = tables[model].findIndex((r) => matchesWhere(model, r, args?.where));
        if (idx !== -1) {
          const existing = tables[model][idx];
          const patch: RecordRow = {};
          for (const [k, v] of Object.entries(args?.update || {})) {
            if (v !== undefined) patch[k] = reviveDates(v);
          }
          const updated = { ...existing, ...patch, updatedAt: new Date() };
          tables[model][idx] = updated;
          persist();
          return projectRow(model, updated, args);
        }
        const created = createRowInternal(model, args?.create || {}, args);
        persist();
        return created;
      },

      async aggregate(args: any) {
        const rows = tables[model].filter((r) => matchesWhere(model, r, args?.where));
        const result: RecordRow = {};
        if (args?._sum) {
          result._sum = {};
          for (const field of Object.keys(args._sum)) {
            if (!args._sum[field]) continue;
            result._sum[field] =
              rows.length === 0
                ? null
                : rows.reduce((acc, r) => acc + Number(r[field] || 0), 0);
          }
        }
        if (args?._count) {
          result._count = rows.length;
        }
        return result;
      },

      async groupBy(args: any) {
        const byFields: string[] = Array.isArray(args?.by) ? args.by : [args?.by];
        const rows = tables[model].filter((r) => matchesWhere(model, r, args?.where));
        const groups = new Map<string, RecordRow[]>();

        for (const r of rows) {
          const key = JSON.stringify(byFields.map((f) => r[f]));
          const bucket = groups.get(key) || [];
          bucket.push(r);
          groups.set(key, bucket);
        }

        const out: RecordRow[] = [];
        for (const bucket of groups.values()) {
          const sample = bucket[0];
          const entry: RecordRow = {};
          for (const f of byFields) {
            entry[f] = sample[f];
          }
          if (args?._count) {
            entry._count = bucket.length;
          }
          if (args?._sum) {
            entry._sum = {};
            for (const field of Object.keys(args._sum)) {
              if (!args._sum[field]) continue;
              entry._sum[field] = bucket.reduce((acc, r) => acc + Number(r[field] || 0), 0);
            }
          }
          out.push(entry);
        }
        return out;
      },
    };
  }

  const client: Record<string, any> = {};
  for (const m of MODEL_NAMES) {
    client[m] = buildDelegate(m);
  }

  client.$transaction = async (arg: any) => {
    if (Array.isArray(arg)) {
      const results = await Promise.all(arg);
      persist();
      return results;
    }
    const snapshot = cloneTables(tables);
    inTransaction = true;
    try {
      const result = await arg(client);
      inTransaction = false;
      persist();
      return result;
    } catch (err) {
      tables = snapshot;
      inTransaction = false;
      throw err;
    }
  };

  client.$disconnect = async () => {};

  return client;
}
