import fs from 'node:fs';
const profile = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
if (profile.defaultAction !== 'SCMP_ACT_ERRNO') throw new Error('Expected Docker default deny profile');
const sandboxCalls = new Set(['clone', 'unshare', 'mount', 'umount2', 'pivot_root', 'setns', 'fsopen', 'fsconfig', 'fsmount', 'move_mount', 'open_tree', 'mount_setattr']);
profile.syscalls = profile.syscalls.map(rule => ({ ...rule, names: rule.names.filter(name => !sandboxCalls.has(name)) })).filter(rule => rule.names.length);
profile.syscalls.push({ names: [...sandboxCalls], action: 'SCMP_ACT_ALLOW' });
fs.writeFileSync(process.argv[3], JSON.stringify(profile, null, 2) + '\n');
