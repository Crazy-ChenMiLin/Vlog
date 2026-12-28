import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('deployment_policy', Path(__file__).with_name('check-deployment-policy.py'))
policy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(policy)


class DeploymentPolicyTests(unittest.TestCase):
    def fixture(self):
        return [{'Config': {'Labels': {'com.docker.compose.project': 'zhiguang-contextforge',
                                       'com.docker.compose.service': 'gateway'},
                            'Env': [f'{k}={v}' for k, v in policy.POLICY.items()] + ['SECRET=ignored']},
                 'HostConfig': {'PortBindings': {'4444/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '4444'}]}},
                 'State': {'Health': {'Status': 'healthy'}}}]

    def test_detects_duplicate_and_missing_policy_settings(self):
        data = self.fixture()
        self.assertEqual(policy.verify(data), [])
        data[0]['Config']['Env'].append('TRUST_PROXY_AUTH=true')
        data[0]['Config']['Env'].remove('CACHE_TYPE=memory')
        self.assertEqual(set(policy.verify(data)), {'TRUST_PROXY_AUTH', 'CACHE_TYPE'})

    def test_detects_public_port_and_unhealthy_gateway(self):
        data = self.fixture()
        data[0]['HostConfig']['PortBindings']['4444/tcp'][0]['HostIp'] = '0.0.0.0'
        data[0]['State']['Health']['Status'] = 'unhealthy'
        self.assertEqual(policy.verify(data), ['loopback_port_binding', 'gateway_health'])
