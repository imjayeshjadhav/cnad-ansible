# Troubleshooting an UNREACHABLE host

Case study Q4: *one server reports `UNREACHABLE` during playbook execution.*

`UNREACHABLE` means Ansible never got as far as running a task: the SSH connection
(or the Python interpreter behind it) failed. `FAILED` is different. It means the
host was reached and a task returned an error. So the fault is in the path to
the host, not in the playbook.

```
fatal: [db01]: UNREACHABLE! => {"changed": false,
  "msg": "Failed to connect to the host via ssh: ssh: connect to host 172.31.10.20 port 22: Connection timed out",
  "unreachable": true}
```

The other hosts carry on. Ansible removes only the unreachable host from the run and
records it in `retry/site.retry`.

## 1. Read the error message: it names the layer that failed

| Message contains | Layer | Most likely cause |
|---|---|---|
| `Connection timed out` | Network | Instance stopped, security group or NACL blocks port 22, wrong IP |
| `No route to host` | Network | Instance or container is down, wrong subnet |
| `Connection refused` | SSH service | Host is up but `sshd` is not running or listens on another port |
| `Permission denied (publickey)` | Authentication | Wrong key file, wrong `ansible_user`, key not in `authorized_keys` |
| `Host key verification failed` | Host identity | Instance was rebuilt with the same IP: stale entry in `known_hosts` |
| `Could not resolve hostname` | DNS / inventory | Typo in `ansible_host`, or a name with no DNS record |
| `/usr/bin/python3: not found` | Interpreter | Minimal image without Python (reported as UNREACHABLE or MODULE FAILURE) |

## 2. Narrow it down with Ansible itself

```bash
# What does Ansible think it is connecting to? (IP, user, key, interpreter)
ansible-inventory -i inventory.aws.ini --host db01

# Is it only this host, or every host? (one host = that host; all hosts = the control node or key)
ansible -i inventory.aws.ini all -m ping

# Full connection debugging: shows the exact ssh command line and where it stops
ansible -i inventory.aws.ini db01 -m ping -vvvv

# Every run is logged: look at earlier runs too
grep -n "UNREACHABLE" logs/ansible.log | tail
```

With `-vvvv`, look for the `SSH: EXEC ssh ...` line. Copy it, or run plain `ssh`
yourself, to take Ansible out of the picture:

```bash
ssh -v -i ~/.ssh/learnhub-aws.pem ubuntu@203.0.113.20
```

## 3. Check the layers from the bottom up

1. **Is the machine running?** In the EC2 console, check the instance state and the status
   checks (2/2). In the local lab, run `docker ps --filter name=db01`.
2. **Is the address right?** The public IP of an EC2 instance changes after a stop and start.
   Compare it with `ansible_host` in the inventory.
3. **Is port 22 open from here?** `nc -vz 203.0.113.20 22`. If it times out, check the instance's
   security group for an inbound rule `22/tcp` from *your current* public IP
   (`curl -s https://checkip.amazonaws.com`).
4. **Is sshd running?** Use EC2 Instance Connect or the serial console, then run `systemctl status ssh`.
5. **Is it the right key and user?** Ubuntu AMIs use `ubuntu`. The key file must be `chmod 400`.
   If the instance was rebuilt, remove the old host key with `ssh-keygen -R <ip>`.
6. **Can Python run?** `ansible db01 -m raw -a "command -v python3"`. The `raw` module needs no Python.

## 4. Fix and resume, without redoing the healthy hosts

```bash
# After fixing the cause, rerun only the hosts that failed:
ansible-playbook -i inventory.aws.ini playbooks/site.yml --limit @retry/site.retry

# Or target the one host:
ansible-playbook -i inventory.aws.ini playbooks/site.yml --limit db01
```

Because every task is idempotent, rerunning `site.yml` on everything is also safe. The
healthy hosts report `changed=0`.

## Useful settings already in `ansible.cfg`

| Setting | Why |
|---|---|
| `log_path = logs/ansible.log` | Keeps a history of every run, so you can see when a host started failing |
| `retry_files_enabled = True` | Writes failed hosts to `retry/<playbook>.retry` for `--limit @...` |
| `timeout = 15` | Fails fast on dead hosts instead of hanging |
| `StrictHostKeyChecking=accept-new` | Trusts new hosts automatically but refuses a *changed* key |
| `ServerAliveInterval=15` | Detects a connection that drops halfway through a long task |

## Rehearse it in the local lab

```bash
bash cloud/scripts/lab-up.sh
docker stop db01                                              # simulate an instance going down
bash cloud/scripts/ansible.sh lab playbooks/site.yml          # db01: UNREACHABLE, others continue
bash cloud/scripts/ansible.sh lab ansible db01 -m ping -vvvv  # "No route to host"
docker start db01                                             # fix
bash cloud/scripts/ansible.sh lab playbooks/site.yml --limit @retry/site.retry
```

Other faults worth practising:

- **Wrong key:** set `ansible_ssh_private_key_file` to a missing file. You get `Permission denied (publickey)`.
- **sshd stopped:** run `docker exec db01 systemctl stop ssh`. You get `Connection refused`.
- **Stale host key:** recreate the container, then connect without running `ssh-keygen -R`. You get `Host key verification failed`. (The lab script clears these, so remove that step to see the error.)
