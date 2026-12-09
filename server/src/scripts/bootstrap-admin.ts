import bcrypt from 'bcryptjs';
import { Role } from '@prisma/client';
import { prisma } from '../utils/db';
import { StrongPasswordSchema } from '../routes/auth';
import { recordPermissionAudit } from '../services/authorization';

async function bootstrapAdmin() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const fullName = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'System Administrator';
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;

  if (!email || !password) {
    console.error(
      'ERROR: BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD environment variables are required.'
    );
    process.exit(1);
  }

  const parsedPassword = StrongPasswordSchema.safeParse(password);
  if (!parsedPassword.success) {
    console.error(
      `ERROR: BOOTSTRAP_ADMIN_PASSWORD failed complexity validation: ${parsedPassword.error.errors[0]?.message}`
    );
    process.exit(1);
  }

  const existingUsers = await prisma.user.count();
  if (existingUsers > 0) {
    console.error(
      'ERROR: Database already contains provisioned users. bootstrap:admin can only run on an uninitialized database.'
    );
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const created = await prisma.$transaction(async (tx) => {
    const dept = await tx.department.upsert({
      where: { name: 'Executive Management' },
      update: {},
      create: {
        name: 'Executive Management',
        description: 'Corporate governance and system administration',
      },
    });

    const emp = await tx.employee.create({
      data: {
        employeeCode: 'EMP-001',
        name: fullName,
        email,
        phone: '+00 00000 00000',
        departmentId: dept.id,
        designation: 'System Administrator',
        joiningDate: new Date(),
      },
    });

    const admin = await tx.user.create({
      data: {
        email,
        fullName,
        passwordHash,
        role: Role.SUPER_ADMIN,
        isActive: true,
        employeeId: emp.id,
      },
    });

    await recordPermissionAudit(
      {
        actorId: admin.id,
        actorEmail: admin.email,
        targetUserId: admin.id,
        targetEmail: admin.email,
        action: 'CLI_BOOTSTRAP_SUPER_ADMIN',
        newRole: Role.SUPER_ADMIN,
        reason: 'CLI initial administrator bootstrap',
      },
      tx
    );

    return admin;
  });

  console.log(`Initialized SUPER_ADMIN account for ${created.email} (id: ${created.id}).`);
}

bootstrapAdmin()
  .catch((err) => {
    console.error('Failed to bootstrap initial administrator:', err.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
