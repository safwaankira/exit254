//! Quiet Limit: pay a supplier up to a limit nobody else can see.
//! The owner publishes only a hash of (payee, limit, salt). Each payment carries a
//! proof that it is within the limit, so staff or a bot can pay without knowing
//! how high the limit goes, and without the owner's key.
#![no_std]
mod groth16;
#[cfg(test)]
mod test;
#[cfg(test)]
mod testdata;

pub use groth16::{Proof, VerifyingKey};
use soroban_poseidon::poseidon_hash;
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, crypto::bls12_381::Bls12381Fr,
    token::TokenClient, vec, xdr::ToXdr, Address, Bytes, Env, U256,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    UnknownLimit = 1,
    BadProof = 2,
    AlreadyPaid = 3,
    BadAmount = 4,
    BadCommitment = 5,
}

#[contracttype]
enum Key {
    Owner,
    Token,
    Vk,
    Limit(U256),
    Paid(u64),
}

#[contractevent]
pub struct PaidOut {
    #[topic]
    pub payee: Address,
    pub amount: i128,
    pub payment_id: u64,
}

#[contract]
pub struct QuietLimit;

#[contractimpl]
impl QuietLimit {
    pub fn __constructor(env: Env, owner: Address, token: Address, vk: VerifyingKey) {
        let s = env.storage().instance();
        s.set(&Key::Owner, &owner);
        s.set(&Key::Token, &token);
        s.set(&Key::Vk, &vk);
    }

    /// Owner allows payments under a hidden limit.
    pub fn allow(env: Env, commitment: U256) -> Result<(), Error> {
        Self::owner(&env).require_auth();
        if !groth16::in_field(&env, &commitment) {
            return Err(Error::BadCommitment);
        }
        env.storage().persistent().set(&Key::Limit(commitment), &true);
        Ok(())
    }

    /// Owner withdraws a permission.
    pub fn revoke(env: Env, commitment: U256) {
        Self::owner(&env).require_auth();
        env.storage().persistent().remove(&Key::Limit(commitment));
    }

    /// Anyone with a valid proof can trigger the payment. Money only goes to the committed payee.
    pub fn pay(
        env: Env,
        commitment: U256,
        payee: Address,
        amount: i128,
        payment_id: u64,
        proof: Proof,
    ) -> Result<(), Error> {
        let store = env.storage();
        if !store.persistent().has(&Key::Limit(commitment.clone())) {
            return Err(Error::UnknownLimit);
        }
        if store.persistent().has(&Key::Paid(payment_id)) {
            return Err(Error::AlreadyPaid);
        }
        if amount <= 0 || amount > u64::MAX as i128 {
            return Err(Error::BadAmount);
        }
        let vk: VerifyingKey = store.instance().get(&Key::Vk).unwrap();
        let signals = vec![
            &env,
            commitment,
            Self::payee_field(env.clone(), payee.clone()),
            U256::from_u128(&env, amount as u128),
            U256::from_u128(&env, payment_id as u128),
        ];
        if !groth16::verify(&env, &vk, &proof, &signals) {
            return Err(Error::BadProof);
        }
        store.persistent().set(&Key::Paid(payment_id), &true);
        let token: Address = store.instance().get(&Key::Token).unwrap();
        TokenClient::new(&env, &token).transfer(&env.current_contract_address(), &payee, &amount);
        PaidOut { payee, amount, payment_id }.publish(&env);
        Ok(())
    }

    /// For an auditor who was told the limit: does it match what was committed?
    pub fn audit(env: Env, commitment: U256, payee: Address, limit: u64, salt: U256) -> bool {
        let inputs = vec![
            &env,
            Self::payee_field(env.clone(), payee),
            U256::from_u128(&env, limit as u128),
            salt,
        ];
        poseidon_hash::<4, Bls12381Fr>(&env, &inputs) == commitment
    }

    /// An address as one circuit number: sha256 with the top byte cleared.
    pub fn payee_field(env: Env, payee: Address) -> U256 {
        let mut h = env.crypto().sha256(&payee.to_xdr(&env)).to_array();
        h[0] = 0;
        U256::from_be_bytes(&env, &Bytes::from_array(&env, &h))
    }

    fn owner(env: &Env) -> Address {
        env.storage().instance().get(&Key::Owner).unwrap()
    }
}
