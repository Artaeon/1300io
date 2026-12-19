require('dotenv').config({ quiet: true });
const { PrismaClient } = require('@prisma/client');
const { activeChecklist, applyDefects, propertySnapshot } = require('./lib/inspectionLifecycle');
const prisma = new PrismaClient();

const day = (offset) => new Date(Date.now() + offset * 86400000);
const deadline = (offset) => day(offset).toISOString().slice(0, 10);

async function seedDemo(tx) {
    await tx.$executeRaw`LOCK TABLE "Property" IN SHARE ROW EXCLUSIVE MODE`;
    const organizations = await tx.organization.findMany({ select: { id: true }, take: 2 });
    if (organizations.length !== 1 || await tx.property.count()) {
        throw new Error('Demo requires one organization from /setup and an empty property list.');
    }
    const checklist = await activeChecklist(tx, []);
    const items = checklist.flatMap(category => category.items);
    const handrail = items.find(item => item.text.includes('Geländer und Handläufe'));
    if (!handrail) throw new Error('Demo requires the sample checklist. Run npm run db:seed first.');

    const examples = [
        { address: 'Musterhof 1, Beispielstadt', owner_name: 'Demo Hausverwaltung', units_count: 18 },
        { address: 'Beispielring 7, Musterort', owner_name: 'Demo Wohnbau', units_count: 12 },
        { address: 'Modellplatz 5, Beispielstadt', owner_name: 'Demo Wohnbau', units_count: 28 },
    ];
    const findings = [
        { location: 'Stiege A, 1. OG', comment: 'Handlauf locker', assignee: 'Haustechnik', dueDate: deadline(3) },
        { location: 'Stiege B, EG', comment: 'Endkappe fehlt', assignee: 'Montageteam', dueDate: deadline(7) },
    ];

    for (const [index, example] of examples.entries()) {
        const property = await tx.property.create({
            data: { ...example, organizationId: organizations[0].id },
        });
        if (index === 2) continue;
        const ended = day(index === 0 ? -1 : -380);
        const inspection = await tx.inspection.create({
            data: {
                property_id: property.id, inspector_name: 'Demo Prüfteam',
                checklist, propertySnapshot: propertySnapshot(property),
                date: new Date(ended.getTime() - 3600000), ended_at: ended, status: 'COMPLETED',
                results: {
                    create: items.map(item => {
                        const flagged = index === 0 && item.id === handrail.id;
                        return {
                            checklist_item_id: item.id,
                            status: flagged ? 'DEFECT' : 'OK',
                            findings: flagged ? findings : [],
                        };
                    }),
                },
            },
            include: { results: true },
        });
        await applyDefects(tx, property.id, inspection.results);
    }
}

async function main() {
    if (!['development', 'test'].includes(process.env.NODE_ENV)) {
        throw new Error('Demo is available only in development or test.');
    }
    await prisma.$transaction(seedDemo);
    console.log('Created three demo properties, two reports and two open defects.');
}

main()
    .catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
