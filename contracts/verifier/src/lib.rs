//! Groth16 verifier on BLS12-381. One deployment per circuit: the verifying key
//! is set once in the constructor and can never change. There is no admin.
#![no_std]
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype,
    crypto::bls12_381::{Bls12381Fr, Bls12381G1Affine, Bls12381G2Affine},
    vec, Bytes, Env, Vec, U256,
};

/// BLS12-381 scalar field size. Signals must be below it: the host reduces larger
/// numbers silently, which would let one proof pass under two different inputs.
const R: [u8; 32] = [
    0x73, 0xed, 0xa7, 0x53, 0x29, 0x9d, 0x7d, 0x48, 0x33, 0x39, 0xd8, 0x08, 0x09, 0xa1, 0xd8, 0x05,
    0x53, 0xbd, 0xa4, 0x02, 0xff, 0xfe, 0x5b, 0xfe, 0xff, 0xff, 0xff, 0xff, 0x00, 0x00, 0x00, 0x01,
];

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    WrongSignalCount = 1,
    SignalTooLarge = 2,
}

#[contracttype]
#[derive(Clone)]
pub struct VerifyingKey {
    pub alpha: Bls12381G1Affine,
    pub beta: Bls12381G2Affine,
    pub gamma: Bls12381G2Affine,
    pub delta: Bls12381G2Affine,
    pub ic: Vec<Bls12381G1Affine>,
}

#[contracttype]
#[derive(Clone)]
pub struct Proof {
    pub a: Bls12381G1Affine,
    pub b: Bls12381G2Affine,
    pub c: Bls12381G1Affine,
}

#[contracttype]
enum Key {
    Vk,
}

#[contract]
pub struct Verifier;

#[contractimpl]
impl Verifier {
    pub fn __constructor(env: Env, vk: VerifyingKey) {
        env.storage().instance().set(&Key::Vk, &vk);
    }

    pub fn vk(env: Env) -> VerifyingKey {
        env.storage().instance().get(&Key::Vk).unwrap()
    }

    /// True only if the proof holds for exactly these public signals.
    pub fn verify(env: Env, proof: Proof, signals: Vec<U256>) -> Result<bool, Error> {
        let vk = Self::vk(env.clone());
        if signals.len() + 1 != vk.ic.len() {
            return Err(Error::WrongSignalCount);
        }
        let r = U256::from_be_bytes(&env, &Bytes::from_array(&env, &R));
        let mut scalars: Vec<Bls12381Fr> = Vec::new(&env);
        for s in signals.iter() {
            if s >= r {
                return Err(Error::SignalTooLarge);
            }
            scalars.push_back(Bls12381Fr::from_u256(s));
        }
        let bls = env.crypto().bls12_381();
        let ic0 = vk.ic.get(0).unwrap();
        let x = if scalars.is_empty() {
            ic0
        } else {
            bls.g1_add(&ic0, &bls.g1_msm(vk.ic.slice(1..), scalars))
        };
        // The host checks that every point is on the curve and in the right subgroup.
        Ok(bls.pairing_check(
            vec![&env, -proof.a, vk.alpha, x, proof.c],
            vec![&env, proof.b, vk.beta, vk.gamma, vk.delta],
        ))
    }
}
